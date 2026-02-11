-- Migration 001: Add OAuth2/SSO columns to common.users
--
-- Adds support for SSO authentication alongside existing email+password.
-- All existing users default to auth_method='local' (non-breaking).
--
-- Run this migration before deploying the OAuth2 feature.

-- auth_method: 'local' (email+password), 'oauth2' (SSO only), 'both' (either)
ALTER TABLE common.users ADD COLUMN IF NOT EXISTS auth_method VARCHAR(20) DEFAULT 'local';

-- SSO provider identifier (e.g. "hospital1_azure", "google")
ALTER TABLE common.users ADD COLUMN IF NOT EXISTS sso_provider VARCHAR(50);

-- Unique user ID from the SSO provider (the "sub" claim from OIDC ID token)
ALTER TABLE common.users ADD COLUMN IF NOT EXISTS sso_provider_id VARCHAR(255);

-- Index for SSO lookups (find user by provider + provider user ID)
CREATE INDEX IF NOT EXISTS idx_users_sso ON common.users(sso_provider, sso_provider_id);

-- Index for filtering by auth method
CREATE INDEX IF NOT EXISTS idx_users_auth_method ON common.users(auth_method);


-- ══════════════════════════════════════════════════════════════════════
-- Phase 5 (future): DB-based provider configuration
-- Uncomment and run when implementing admin UI for managing providers.
-- ══════════════════════════════════════════════════════════════════════
--
-- CREATE TABLE IF NOT EXISTS common.oidc_providers (
--     provider_id      SERIAL PRIMARY KEY,
--     provider_code    VARCHAR(50) UNIQUE NOT NULL,
--     client_id_fk     INTEGER REFERENCES common.clients(client_id),
--     display_name     VARCHAR(100) NOT NULL,
--     oidc_client_id   VARCHAR(255) NOT NULL,
--     oidc_client_secret VARCHAR(500) NOT NULL,
--     issuer           VARCHAR(500) NOT NULL,
--     authorization_endpoint VARCHAR(500),
--     token_endpoint   VARCHAR(500),
--     userinfo_endpoint VARCHAR(500),
--     jwks_uri         VARCHAR(500),
--     scopes           VARCHAR(200) DEFAULT 'openid email profile',
--     use_pkce         BOOLEAN DEFAULT TRUE,
--     is_active        BOOLEAN DEFAULT TRUE,
--     created_dt       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
--     updated_dt       TIMESTAMP DEFAULT CURRENT_TIMESTAMP
-- );
