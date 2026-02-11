"""
OIDC Service — Provider-agnostic OpenID Connect client.

Handles:
- PKCE (S256) generation for public client security
- Authorization URL construction
- Authorization code exchange for tokens
- ID token validation (RS256/ES256 via JWKS)
- Userinfo endpoint fallback for email extraction

Usage:
    service = OidcService()
    verifier, challenge = service.generate_pkce()
    url = service.build_authorize_url(config, redirect_uri, state, nonce, challenge)
    tokens = await service.exchange_code(config, code, redirect_uri, verifier)
    claims = service.validate_id_token(config, id_token, nonce)
"""

import hashlib
import base64
import secrets
import logging
from dataclasses import dataclass, field
from typing import Optional

import httpx
import jwt as pyjwt
from jwt import PyJWKClient

logger = logging.getLogger(__name__)

# Cache JWK clients per JWKS URI to avoid repeated key fetches
_jwk_clients: dict[str, PyJWKClient] = {}


@dataclass
class OidcProviderConfig:
    """Configuration for a single OIDC provider."""

    provider_id: str
    client_id: str
    client_secret: str
    issuer: str
    authorization_endpoint: str
    token_endpoint: str
    userinfo_endpoint: str = ""
    jwks_uri: str = ""
    scopes: list[str] = field(default_factory=lambda: ["openid", "email", "profile"])
    use_pkce: bool = True
    tenant_client_id: int = 0  # Maps to common.clients.client_id
    display_name: str = ""


class OidcService:
    """Provider-agnostic OIDC client."""

    # ── PKCE ───────────────────────────────────────────────────────────

    @staticmethod
    def generate_pkce() -> tuple[str, str]:
        """
        Generate PKCE code_verifier and code_challenge (S256).

        Returns:
            (code_verifier, code_challenge) tuple.
        """
        code_verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
        code_challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
        return code_verifier, code_challenge

    # ── Authorization URL ──────────────────────────────────────────────

    @staticmethod
    def build_authorize_url(
        config: OidcProviderConfig,
        redirect_uri: str,
        state: str,
        nonce: str,
        code_challenge: Optional[str] = None,
    ) -> str:
        """
        Build the OIDC authorization endpoint URL.

        Args:
            config: Provider configuration.
            redirect_uri: Where the provider should redirect after auth.
            state: Random string for CSRF protection.
            nonce: Random string for ID token replay protection.
            code_challenge: PKCE S256 challenge (omit if provider doesn't support PKCE).

        Returns:
            Full authorization URL to redirect the user to.
        """
        params = {
            "response_type": "code",
            "client_id": config.client_id,
            "redirect_uri": redirect_uri,
            "scope": " ".join(config.scopes),
            "state": state,
            "nonce": nonce,
        }
        if code_challenge:
            params["code_challenge"] = code_challenge
            params["code_challenge_method"] = "S256"

        from urllib.parse import urlencode

        return f"{config.authorization_endpoint}?{urlencode(params)}"

    # ── Token Exchange ─────────────────────────────────────────────────

    @staticmethod
    async def exchange_code(
        config: OidcProviderConfig,
        code: str,
        redirect_uri: str,
        code_verifier: Optional[str] = None,
    ) -> dict:
        """
        Exchange authorization code for tokens.

        Args:
            config: Provider configuration.
            code: Authorization code from callback.
            redirect_uri: Must match the one used in the authorization request.
            code_verifier: PKCE verifier (required if PKCE was used).

        Returns:
            Token response dict with access_token, id_token, etc.
        """
        data = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": config.client_id,
            "client_secret": config.client_secret,
        }
        if code_verifier:
            data["code_verifier"] = code_verifier

        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                config.token_endpoint,
                data=data,
                headers={"Accept": "application/json"},
            )
            resp.raise_for_status()
            return resp.json()

    # ── ID Token Validation ────────────────────────────────────────────

    @staticmethod
    def validate_id_token(
        config: OidcProviderConfig,
        id_token: str,
        nonce: str,
    ) -> dict:
        """
        Validate and decode an OIDC ID token.

        Validates:
        - RS256/ES256 signature via provider's JWKS
        - Issuer matches config
        - Audience matches config.client_id
        - Nonce matches (replay protection)
        - Token is not expired

        Args:
            config: Provider configuration (must have jwks_uri).
            id_token: Raw JWT string from the token endpoint.
            nonce: The nonce sent in the authorization request.

        Returns:
            Decoded claims dict.

        Raises:
            ValueError: If validation fails.
        """
        if not config.jwks_uri:
            raise ValueError("Provider has no jwks_uri configured")

        # Get or create cached JWK client
        if config.jwks_uri not in _jwk_clients:
            _jwk_clients[config.jwks_uri] = PyJWKClient(config.jwks_uri)

        jwk_client = _jwk_clients[config.jwks_uri]
        signing_key = jwk_client.get_signing_key_from_jwt(id_token)

        claims = pyjwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256", "ES256"],
            audience=config.client_id,
            issuer=config.issuer,
            options={"require": ["exp", "iat", "iss", "aud", "nonce"]},
        )

        # Verify nonce
        if claims.get("nonce") != nonce:
            raise ValueError("ID token nonce mismatch")

        return claims

    # ── Userinfo ───────────────────────────────────────────────────────

    @staticmethod
    async def get_userinfo(
        config: OidcProviderConfig,
        access_token: str,
    ) -> dict:
        """
        Fetch user info from the provider's userinfo endpoint.

        Fallback for providers that don't include email in the ID token.

        Args:
            config: Provider configuration (must have userinfo_endpoint).
            access_token: Bearer token from the token exchange.

        Returns:
            User info dict (typically includes email, sub, name).
        """
        if not config.userinfo_endpoint:
            return {}

        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                config.userinfo_endpoint,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            resp.raise_for_status()
            return resp.json()
