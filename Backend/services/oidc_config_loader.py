"""
OIDC Provider Configuration Loader

Loads OIDC provider configs from environment variables.
Phase 1 uses env vars; Phase 5 will add DB-based configuration.

Environment variable format:
    OIDC_PROVIDER_1_ID=hospital1_azure
    OIDC_PROVIDER_1_CLIENT_ID=<azure-app-client-id>
    OIDC_PROVIDER_1_CLIENT_SECRET=<azure-app-client-secret>
    OIDC_PROVIDER_1_DISCOVERY_URL=https://login.microsoftonline.com/{tenant}/v2.0/.well-known/openid-configuration
    OIDC_PROVIDER_1_TENANT_CLIENT_ID=1
    OIDC_PROVIDER_1_DISPLAY_NAME=Hospital SSO

    OIDC_PROVIDER_2_ID=...
    (repeat for additional providers)
"""

import os
import logging
from typing import Optional

import httpx

from Backend.services.oidc_service import OidcProviderConfig

logger = logging.getLogger(__name__)

# Module-level cache
_cached_providers: Optional[list[OidcProviderConfig]] = None


async def load_providers_from_env() -> list[OidcProviderConfig]:
    """
    Load OIDC provider configurations from OIDC_PROVIDER_{N}_* env vars.

    For each provider with a DISCOVERY_URL, auto-discovers endpoints from
    the provider's /.well-known/openid-configuration.

    Returns:
        List of OidcProviderConfig objects.
    """
    global _cached_providers
    if _cached_providers is not None:
        return _cached_providers

    providers: list[OidcProviderConfig] = []
    n = 1

    while True:
        prefix = f"OIDC_PROVIDER_{n}_"
        provider_id = os.getenv(f"{prefix}ID")

        if not provider_id:
            break  # No more providers

        client_id = os.getenv(f"{prefix}CLIENT_ID", "")
        client_secret = os.getenv(f"{prefix}CLIENT_SECRET", "")
        discovery_url = os.getenv(f"{prefix}DISCOVERY_URL", "")
        display_name = os.getenv(f"{prefix}DISPLAY_NAME", provider_id)

        try:
            tenant_client_id = int(os.getenv(f"{prefix}TENANT_CLIENT_ID", "0"))
        except ValueError:
            tenant_client_id = 0

        if not client_id or not client_secret:
            logger.warning(
                "OIDC provider %s missing CLIENT_ID or CLIENT_SECRET, skipping",
                provider_id,
            )
            n += 1
            continue

        # Auto-discover endpoints if discovery URL is provided
        issuer = ""
        authorization_endpoint = ""
        token_endpoint = ""
        userinfo_endpoint = ""
        jwks_uri = ""

        if discovery_url:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.get(discovery_url)
                    resp.raise_for_status()
                    disco = resp.json()

                issuer = disco.get("issuer", "")
                authorization_endpoint = disco.get("authorization_endpoint", "")
                token_endpoint = disco.get("token_endpoint", "")
                userinfo_endpoint = disco.get("userinfo_endpoint", "")
                jwks_uri = disco.get("jwks_uri", "")

                logger.info(
                    "OIDC provider %s: discovered endpoints from %s",
                    provider_id,
                    discovery_url,
                )
            except Exception as e:
                logger.error(
                    "OIDC provider %s: failed to discover endpoints from %s: %s",
                    provider_id,
                    discovery_url,
                    e,
                )
                n += 1
                continue

        # Allow explicit env overrides (useful if discovery fails or for testing)
        issuer = os.getenv(f"{prefix}ISSUER", issuer)
        authorization_endpoint = os.getenv(f"{prefix}AUTHORIZATION_ENDPOINT", authorization_endpoint)
        token_endpoint = os.getenv(f"{prefix}TOKEN_ENDPOINT", token_endpoint)
        userinfo_endpoint = os.getenv(f"{prefix}USERINFO_ENDPOINT", userinfo_endpoint)
        jwks_uri = os.getenv(f"{prefix}JWKS_URI", jwks_uri)

        if not authorization_endpoint or not token_endpoint:
            logger.warning(
                "OIDC provider %s: missing required endpoints, skipping",
                provider_id,
            )
            n += 1
            continue

        config = OidcProviderConfig(
            provider_id=provider_id,
            client_id=client_id,
            client_secret=client_secret,
            issuer=issuer,
            authorization_endpoint=authorization_endpoint,
            token_endpoint=token_endpoint,
            userinfo_endpoint=userinfo_endpoint,
            jwks_uri=jwks_uri,
            use_pkce=True,
            tenant_client_id=tenant_client_id,
            display_name=display_name,
        )
        providers.append(config)
        logger.info("OIDC provider loaded: %s (%s)", provider_id, display_name)
        n += 1

    _cached_providers = providers
    logger.info("Loaded %d OIDC provider(s) from environment", len(providers))
    return providers


def get_provider_by_id(
    providers: list[OidcProviderConfig],
    provider_id: str,
) -> Optional[OidcProviderConfig]:
    """Find a provider config by its provider_id."""
    for p in providers:
        if p.provider_id == provider_id:
            return p
    return None


def get_providers_for_client(
    providers: list[OidcProviderConfig],
    client_id: int,
) -> list[OidcProviderConfig]:
    """Filter providers to those configured for a specific client."""
    return [p for p in providers if p.tenant_client_id == client_id]


def reset_cache() -> None:
    """Clear the cached providers (for testing)."""
    global _cached_providers
    _cached_providers = None
