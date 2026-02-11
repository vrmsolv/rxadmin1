"""
OAuth2 / OIDC Routes

Implements the Authorization Code Flow with PKCE for generic OIDC providers.

Endpoints:
    GET  /auth/oauth2/providers   — List available providers for a client
    GET  /auth/oauth2/authorize   — Start OAuth2 flow (redirect to provider)
    GET  /auth/oauth2/callback    — Handle provider callback, provision user, create session

Security:
    - PKCE (S256) prevents authorization code interception
    - ``state`` parameter (HttpOnly cookie) prevents CSRF
    - ``nonce`` parameter prevents ID token replay
    - All flow cookies are HttpOnly with 5-minute TTL
"""

import logging
import secrets

from fastapi import APIRouter, HTTPException, Request, Response, Query
from fastapi.responses import RedirectResponse

from Backend.modules.common.config import (
    COOKIE_SECURE,
    COOKIE_SAMESITE,
    COOKIE_DOMAIN,
    FRONTEND_URL,
)
from Backend.modules.common.auth.deps import get_user_service, get_db
from Backend.services.oidc_config_loader import (
    get_provider_by_id,
    get_providers_for_client,
)

logger = logging.getLogger(__name__)

router = APIRouter()


# ── Flow Cookie Helpers ─────────────────────────────────────────────

_OAUTH2_COOKIE_MAX_AGE = 300  # 5 minutes

_OAUTH2_COOKIE_NAMES = [
    "oauth2_state",
    "oauth2_nonce",
    "oauth2_verifier",
    "oauth2_provider",
]


def _set_flow_cookie(
    response: Response, name: str, value: str
) -> None:
    """Set a short-lived HttpOnly cookie for the OAuth2 flow."""
    response.set_cookie(
        key=name,
        value=value,
        httponly=True,
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
        domain=COOKIE_DOMAIN,
        max_age=_OAUTH2_COOKIE_MAX_AGE,
        path="/",
    )


def _clear_flow_cookies(response: Response) -> None:
    """Delete all OAuth2 flow cookies."""
    for name in _OAUTH2_COOKIE_NAMES:
        response.delete_cookie(name, path="/", domain=COOKIE_DOMAIN)


# ── Endpoints ───────────────────────────────────────────────────────


@router.get("/auth/oauth2/providers", summary="List OAuth2 Providers")
async def list_providers(
    request: Request,
    client_code: str = Query(default="", description="Client code to filter providers"),
):
    """
    Return available OAuth2/OIDC providers for the login page.

    Called by the frontend on the login page to decide which "Sign in with ..."
    buttons to render.  No authentication required.

    Args:
        client_code: Optional client identifier.  If provided, only providers
                     configured for that client are returned.

    Returns:
        JSON list of ``{provider_id, display_name}`` objects.
    """
    providers = request.app.state.oidc_providers or []

    # If a client_code is given, resolve to client_id and filter
    if client_code:
        db = get_db(request)
        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT client_id FROM common.clients WHERE client_code = %s LIMIT 1",
                    (client_code,),
                )
                row = cur.fetchone()
                client_id = row[0] if row else 0
        finally:
            db.put_connection(conn)

        providers = get_providers_for_client(providers, client_id)

    return {
        "success": True,
        "data": [
            {"provider_id": p.provider_id, "display_name": p.display_name}
            for p in providers
        ],
    }


@router.get("/auth/oauth2/authorize", summary="Start OAuth2 Flow")
async def oauth2_authorize(
    request: Request,
    response: Response,
    provider_id: str = Query(..., description="OIDC provider identifier"),
):
    """
    Initiate the OAuth2 Authorization Code Flow.

    Generates PKCE, state, and nonce values, stores them in HttpOnly cookies,
    and redirects the user to the OIDC provider's authorization endpoint.
    """
    providers = request.app.state.oidc_providers or []
    config = get_provider_by_id(providers, provider_id)
    if not config:
        raise HTTPException(status_code=404, detail="Unknown provider")

    oidc_service = request.app.state.oidc_service

    # Generate security values
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)

    code_verifier = None
    code_challenge = None
    if config.use_pkce:
        code_verifier, code_challenge = oidc_service.generate_pkce()

    # Build callback URL
    frontend_base = FRONTEND_URL.rstrip("/")
    redirect_uri = f"{frontend_base}/core-api/v1/auth/oauth2/callback"

    # Build authorization URL
    authorize_url = oidc_service.build_authorize_url(
        config=config,
        redirect_uri=redirect_uri,
        state=state,
        nonce=nonce,
        code_challenge=code_challenge,
    )

    # Store flow state in HttpOnly cookies (5-min TTL)
    _set_flow_cookie(response, "oauth2_state", state)
    _set_flow_cookie(response, "oauth2_nonce", nonce)
    _set_flow_cookie(response, "oauth2_verifier", code_verifier or "")
    _set_flow_cookie(response, "oauth2_provider", provider_id)

    return RedirectResponse(authorize_url, status_code=302)


@router.get("/auth/oauth2/callback", summary="OAuth2 Callback")
async def oauth2_callback(
    request: Request,
    response: Response,
    code: str = Query(default="", description="Authorization code"),
    state: str = Query(default="", description="State parameter"),
    error: str = Query(default="", description="Error from provider"),
    error_description: str = Query(default="", description="Error details"),
):
    """
    Handle the callback from the OIDC provider.

    Steps:
        1. Validate ``state`` matches the cookie (CSRF protection).
        2. Exchange the authorization code for tokens (with PKCE verifier).
        3. Validate the ID token (RS256 signature + nonce).
        4. Extract the user's email from the ID token or userinfo endpoint.
        5. JIT provision the user in ``common.users`` if first login.
        6. Issue our internal JWT session (skip MFA for OAuth users).
        7. Set the ``token`` HttpOnly cookie and redirect to ``/modules``.

    On error, redirects to the login page with an ``oauth_error`` query param.
    """
    frontend_base = FRONTEND_URL.rstrip("/")

    # ── Handle provider-side errors ─────────────────────────────────
    if error:
        logger.warning("OAuth2 provider error: %s — %s", error, error_description)
        _clear_flow_cookies(response)
        error_msg = error_description or error
        return RedirectResponse(
            f"{frontend_base}/login?oauth_error={error_msg}",
            status_code=302,
        )

    # ── Validate state (CSRF protection) ────────────────────────────
    stored_state = request.cookies.get("oauth2_state")
    if not stored_state or stored_state != state:
        logger.warning("OAuth2 callback: state mismatch")
        _clear_flow_cookies(response)
        return RedirectResponse(
            f"{frontend_base}/login?oauth_error=Invalid+state+parameter",
            status_code=302,
        )

    nonce = request.cookies.get("oauth2_nonce", "")
    code_verifier = request.cookies.get("oauth2_verifier", "")
    provider_id = request.cookies.get("oauth2_provider", "")

    providers = request.app.state.oidc_providers or []
    config = get_provider_by_id(providers, provider_id)
    if not config:
        _clear_flow_cookies(response)
        return RedirectResponse(
            f"{frontend_base}/login?oauth_error=Unknown+provider",
            status_code=302,
        )

    oidc_service = request.app.state.oidc_service
    redirect_uri = f"{frontend_base}/core-api/v1/auth/oauth2/callback"

    try:
        # ── Exchange code for tokens ────────────────────────────────
        token_response = await oidc_service.exchange_code(
            config=config,
            code=code,
            redirect_uri=redirect_uri,
            code_verifier=code_verifier or None,
        )

        id_token = token_response.get("id_token", "")
        access_token = token_response.get("access_token", "")

        if not id_token:
            raise ValueError("Provider did not return an id_token")

        # ── Validate ID token ───────────────────────────────────────
        claims = oidc_service.validate_id_token(config, id_token, nonce)

        # ── Extract email ───────────────────────────────────────────
        email = (claims.get("email") or "").strip().lower()
        sso_provider_id = claims.get("sub", "")

        # Fallback: some providers don't include email in the ID token
        if not email and access_token and config.userinfo_endpoint:
            userinfo = await oidc_service.get_userinfo(config, access_token)
            email = (userinfo.get("email") or "").strip().lower()

        if not email:
            raise ValueError("Provider did not return an email address")

        # ── Look up or register (inactive) SSO user ─────────────────
        db = get_db(request)
        user = _resolve_sso_user(
            db=db,
            email=email,
            sso_provider=config.provider_id,
            sso_provider_id=sso_provider_id,
            client_id=config.tenant_client_id,
        )

        # Blocked: new user created as inactive (pending approval)
        if user.get("pending_approval"):
            _clear_flow_cookies(response)
            return RedirectResponse(
                f"{frontend_base}/login?oauth_error="
                "Account+created.+Pending+admin+approval.",
                status_code=302,
            )

        # Blocked: existing user is inactive
        if user.get("inactive"):
            _clear_flow_cookies(response)
            return RedirectResponse(
                f"{frontend_base}/login?oauth_error="
                "Account+is+inactive.+Contact+your+administrator.",
                status_code=302,
            )

        # ── Issue internal session (skip MFA for OAuth users) ───────
        user_service = get_user_service(request)
        session_res = await user_service.issue_internal_session(
            email,
            user["client_id"],
            auth_method="oauth2",
            sso_provider=config.provider_id,
        )
        if not session_res.get("success"):
            raise ValueError(
                session_res.get("error", "Failed to create session")
            )

        token = session_res["token"]

        # ── Set auth cookie ─────────────────────────────────────────
        response.set_cookie(
            key="token",
            value=token,
            httponly=True,
            samesite=COOKIE_SAMESITE,
            secure=COOKIE_SECURE,
            domain=COOKIE_DOMAIN,
            path="/",
        )

        _clear_flow_cookies(response)
        response.headers["Cache-Control"] = "no-store"

        logger.info("OAuth2 login success: %s via %s", email, provider_id)
        return RedirectResponse(f"{frontend_base}/modules", status_code=302)

    except Exception as e:
        logger.error("OAuth2 callback error: %s", e, exc_info=True)
        _clear_flow_cookies(response)
        return RedirectResponse(
            f"{frontend_base}/login?oauth_error=Authentication+failed",
            status_code=302,
        )


# ── SSO User Resolution ───────────────────────────────────────────


def _resolve_sso_user(
    db,
    email: str,
    sso_provider: str,
    sso_provider_id: str,
    client_id: int,
) -> dict:
    """
    Resolve an SSO user for login.

    Three outcomes:
        1. User exists and is active → update SSO fields, return user dict.
        2. User exists but is inactive → return ``{"inactive": True}``.
        3. User does not exist → create with ``is_active=FALSE`` (pending
           admin approval), return ``{"pending_approval": True}``.

    Args:
        db:               Sync Database instance.
        email:            User's email (lowercase).
        sso_provider:     Provider identifier (e.g. "hospital1_azure").
        sso_provider_id:  Unique user ID from the provider (``sub`` claim).
        client_id:        The client/tenant to associate the user with.

    Returns:
        Dict with user data on success, or a status flag on rejection.
    """
    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            # Check if user already exists
            cur.execute(
                """
                SELECT user_id, client_id, email, auth_method, is_active
                FROM common.users
                WHERE lower(email) = %s
                LIMIT 1
                """,
                (email,),
            )
            row = cur.fetchone()

            if row:
                user_id, existing_client_id, _, auth_method, is_active = row

                # Existing but inactive — block login
                if not is_active:
                    return {"inactive": True}

                # Active user — update SSO fields if not already set
                cur.execute(
                    """
                    UPDATE common.users
                    SET sso_provider = COALESCE(sso_provider, %s),
                        sso_provider_id = COALESCE(sso_provider_id, %s),
                        auth_method = CASE
                            WHEN auth_method IS NULL THEN 'oauth2'
                            WHEN auth_method = 'local' THEN 'both'
                            ELSE auth_method
                        END,
                        updated_by = %s
                    WHERE user_id = %s
                    """,
                    (sso_provider, sso_provider_id, email, user_id),
                )
                conn.commit()
                return {
                    "user_id": user_id,
                    "client_id": existing_client_id,
                    "email": email,
                }

            # New user — create as inactive (pending admin approval)
            cur.execute(
                """
                INSERT INTO common.users
                    (email, client_id, auth_method, sso_provider, sso_provider_id,
                     is_active, mfa_enabled, updated_by)
                VALUES (%s, %s, 'oauth2', %s, %s, FALSE, FALSE, %s)
                RETURNING user_id
                """,
                (email, client_id, sso_provider, sso_provider_id, email),
            )
            conn.commit()
            logger.info(
                "SSO user registered as inactive (pending approval): %s (provider=%s)",
                email,
                sso_provider,
            )
            return {"pending_approval": True}

    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        db.put_connection(conn)
