import datetime as dt
import asyncio
import hashlib
import bcrypt
import jwt as pyjwt  # or import jwt, but be consistent
import base64, secrets
import logging
from typing import Optional
import smtplib
import string
from psycopg2 import IntegrityError
from psycopg2.extras import RealDictCursor
from email.mime.text import MIMEText

logger = logging.getLogger(__name__)

from Backend.modules.common.config import (
    SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE, JWT_EXPIRY_HOURS,
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_USE_TLS,
    RESET_TOKEN_TTL_MIN, RESET_REQ_LIMIT_COUNT, RESET_REQ_LIMIT_WINDOW_MIN
)

def _utcnow() -> dt.datetime:
    # timezone-aware UTC
    return dt.datetime.now(dt.timezone.utc)

def _gen_temp_password(length: int = 10) -> str:
        alphabet = string.ascii_letters + string.digits
        return "".join(secrets.choice(alphabet) for _ in range(length))

def send_email(subject, message, to_email=None):
    """Send email using SMTP configuration from config module."""
    if not SMTP_USER or not SMTP_PASSWORD:
        logger.warning("Missing SMTP_USER or SMTP_PASSWORD in environment")
        return

    if not to_email:
        to_email = SMTP_USER  # default to self for testing

    msg = MIMEText(message)
    msg['Subject'] = subject
    msg['From'] = SMTP_USER
    msg['To'] = to_email

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT) as server:
            if SMTP_USE_TLS:
                server.starttls()
            server.login(SMTP_USER, SMTP_PASSWORD)
            server.send_message(msg)
            logger.info(f"Email sent to {to_email}")
    except Exception as e:
        logger.error(f"Error sending email: {e}")


def _sha256_hex(data: bytes) -> str:
    h = hashlib.sha256()
    h.update(data or b"")
    return h.hexdigest()


def hash_token(token: str) -> str:
    if not token:
        raise ValueError("token is required")
    return _sha256_hex(token.encode("utf-8"))  # _sha256_hex(bytes)->hex

def new_token(nbytes: int = 32) -> str:
    return base64.urlsafe_b64encode(secrets.token_bytes(nbytes)).decode("utf-8").rstrip("=")


def _safe_rollback(conn) -> None:
    """Safely rollback a connection, handling closed/broken connections."""
    try:
        if conn and getattr(conn, "closed", 1) == 0:
            conn.rollback()
    except Exception:
        pass


class UserService:
    def __init__(self, db):
        self.db = db

    async def list_client_ids(self) -> dict:
        # Run blocking psycopg2 call in a thread so we don't block the event loop
        def _work():
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT DISTINCT client_id, client_name
                        FROM auth.clients
                        ORDER BY client_id
                    """)
                    rows = cur.fetchall()
                    return {
                        "clients": [
                            {"client_id": r[0], "client_name": r[1]}
                            for r in rows
                        ]
                    }
            finally:
                self.db.put_connection(conn)

        return await asyncio.to_thread(_work)



    # -------- Invites: store email on CLIENTS, not USERS --------
    async def create_client_and_invite(self, client_id: int, client_name: str, email: str, base_url: str) -> dict:
        client_id   = (client_id or "").strip()
        client_name = (client_name or "").strip()
        email       = (email or "").strip().lower()

        if not client_id or not client_name or not email:
            return {"success": False, "error": "Missing client_id / client_name / email"}
        if client_id.lower() == "admin":
            return {"success": False, "error": "client_id 'admin' is reserved"}

        temp_pw = _gen_temp_password()
        hpw = bcrypt.hashpw(temp_pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        expires_at = (_utcnow() + dt.timedelta(hours=24)).replace(tzinfo=None)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # Upsert client + invite metadata on auth.clients table
                cur.execute("""
                    INSERT INTO auth.clients (client_id, client_name, contact_email, temp_pw_hash, invite_expires_at)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (client_id) DO UPDATE
                    SET client_name = EXCLUDED.client_name,
                        contact_email = EXCLUDED.contact_email,
                        temp_pw_hash = EXCLUDED.temp_pw_hash,
                        invite_expires_at = EXCLUDED.invite_expires_at
                """, (client_id, client_name, email, hpw, expires_at))
            conn.commit()
        except Exception as e:
            _safe_rollback(conn)
            logger.error(f"create_client_and_invite error: {e}")
            return {"success": False, "error": "Failed to create client invitation"}
        finally:
            self.db.put_connection(conn)

        token = pyjwt.encode(
            {"sub": email, "client_id": client_id, "action": "complete_setup", "iss": JWT_ISSUER,
                "aud": JWT_AUDIENCE,"exp": expires_at},
            SECRET_KEY, algorithm=JWT_ALGORITHM
        )
        reset_url = f"{base_url.rstrip('/')}/reset_password?token={token}"

        try:
            subject = f"[{client_id}] Welcome — finish account setup"
            body = (
                f"Hello,\n\n"
                f"A new account was created for client '{client_name}' (ID: {client_id}).\n\n"
                f"Set your own password here (valid 24h):\n{reset_url}\n\n"
                f"If you did not expect this, please ignore this email."
            )
            send_email(subject, body, to_email=email)
        except Exception as e:
            logger.error(f"Invite email failed: {e}")

        return {"success": True, "client_id": client_id, "email": email}

    
    # -------- Email OTP (for MFA or passwordless) --------
    async def create_email_otp(self, email: str, ttl_seconds: int = 300) -> dict:
        """
        Generate a 6-digit OTP, store its bcrypt hash for the user_id tied to 'email',
        throttle to 60s using last_sent_dt, and email (or log) the code.
        """
        email_l = (email or "").lower().strip()
        if not email_l:
            return {"success": False, "error": "missing_email"}

        # naive UTC to match 'timestamp without time zone'
        now_utc_naive = _utcnow().replace(tzinfo=None)
        code = f"{secrets.randbelow(1_000_000):06d}"
        code_hash = bcrypt.hashpw(code.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        expires_dt = now_utc_naive + dt.timedelta(seconds=ttl_seconds)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # map email -> user_id
                cur.execute("SELECT user_id FROM auth.users WHERE lower(email)=%s", (email_l,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "unknown_user"}
                user_id = row[0]

                # throttle (60s since last_sent_dt)
                cur.execute("""
                    SELECT last_sent_dt
                    FROM auth.email_otp
                    WHERE user_id=%s
                    ORDER BY otp_id DESC
                    LIMIT 1
                """, (user_id,))
                r = cur.fetchone()
                if r and r[0] and (now_utc_naive - r[0]).total_seconds() < 60:
                    return {"success": False, "error": "too_soon"}

                # keep one row per user: delete old then insert new
                cur.execute("DELETE FROM auth.email_otp WHERE user_id=%s", (user_id,))
                cur.execute("""
                    INSERT INTO auth.email_otp
                        (user_id, code_hash, expires_dt, attempts, last_sent_dt, updated_dt)
                    VALUES (%s, %s, %s, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, (user_id, code_hash, expires_dt))
            conn.commit()
        finally:
            self.db.put_connection(conn)

        # OTP code is sent via email only - never log to stdout for security

        # Send email (works if SMTP_APP_PASSWORD is set)
        try:
            send_email("Your verification code", f"Your code is {code}. It expires in 10 minutes.", to_email=email_l)
        except Exception as e:
            logger.error(f"MFA email send failed: {e}")

        return {"success": True}

    async def verify_email_otp(self, email: str, code: str) -> dict:
        """
        Verify a submitted code against stored bcrypt code_hash for this user_id.
        Deletes the row on success; increments attempts on failure.
        """
        email_l = (email or "").lower().strip()
        code = (code or "").strip()
        if not email_l or not code:
            return {"success": False, "error": "missing"}

        now_utc_naive = _utcnow().replace(tzinfo=None)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # map email -> user_id
                cur.execute("SELECT user_id FROM auth.users WHERE lower(email)=%s", (email_l,))
                r = cur.fetchone()
                if not r:
                    return {"success": False, "error": "unknown_user"}
                user_id = r[0]

                # fetch latest OTP row
                cur.execute("""
                    SELECT code_hash, expires_dt, attempts
                    FROM auth.email_otp
                    WHERE user_id=%s
                    ORDER BY otp_id DESC
                    LIMIT 1
                """, (user_id,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "no_code"}

                db_hash, expires_dt, attempts = row

                # expiry (all naive UTC)
                if now_utc_naive > expires_dt:
                    cur.execute("DELETE FROM auth.email_otp WHERE user_id=%s", (user_id,))
                    conn.commit()
                    return {"success": False, "error": "expired"}

                # compare using bcrypt
                if not bcrypt.checkpw(code.encode("utf-8"), db_hash.encode("utf-8")):
                    cur.execute("""
                        UPDATE auth.email_otp
                        SET attempts = attempts + 1, updated_dt = CURRENT_TIMESTAMP
                        WHERE user_id=%s
                    """, (user_id,))
                    conn.commit()
                    return {"success": False, "error": "bad_code"}

                # success → consume OTP
                cur.execute("DELETE FROM auth.email_otp WHERE user_id=%s", (user_id,))
                conn.commit()
                return {"success": True}
        finally:
            self.db.put_connection(conn)

    
    async def issue_internal_session(
        self,
        email: str,
        client_id: int,
        auth_method: str = "local",
        sso_provider: str | None = None,
    ) -> dict:
        u_email = (email or "").strip().lower()
        if not u_email or not client_id:
            return {"success": False, "error": "Missing email/client_id"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # map email -> user_id (new schema lives in auth.users)
                cur.execute("""
                    SELECT user_id
                    FROM auth.users
                    WHERE lower(email) = %s
                    LIMIT 1
                """, (u_email,))
                r = cur.fetchone()
                if not r:
                    return {"success": False, "error": "user_not_found"}
                user_id = r[0]

                # Role assignment moved to module-specific layer (RxAsset)
                # Auth layer no longer depends on asset schema
                role = None
                
                # LEGACY CODE (commented for reference):
                # Previously queried asset.user_roles/asset.roles at login
                # This created a cross-schema dependency that broke auth when asset schema was missing
                # Modules should now fetch their own roles via module-specific endpoints
                #
                # cur.execute("""
                #     SELECT r.role_name
                #     FROM asset.user_roles ur
                #     JOIN asset.roles r ON r.role_id = ur.role_id
                #     WHERE ur.user_id = %s
                #     ORDER BY CASE r.role_name
                #             WHEN 'Director'   THEN 3
                #             WHEN 'Manager'    THEN 2
                #             WHEN 'Technician' THEN 1
                #             ELSE 0 END DESC
                #     LIMIT 1
                # """, (user_id,))
                # rr = cur.fetchone()
                # role = rr[0].lower() if rr else None

            # issue JWT
            now = _utcnow()
            exp = now + dt.timedelta(hours=JWT_EXPIRY_HOURS)
            payload = {
                "sub": u_email,
                "user_id": user_id,
                "email": u_email,
                "client_id": client_id,
                "tenant_id": client_id,  # Alias for AWS multi-tenancy
                "role": role,
                "auth_method": auth_method,
                "sso_provider": sso_provider,
                "iat": int(now.timestamp()),
                "exp": int(exp.timestamp()),
                "iss": JWT_ISSUER,
                "aud": JWT_AUDIENCE,
            }
            token = pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)
            if isinstance(token, bytes):
                token = token.decode("utf-8")

            # write to auth.sessions (new schema/columns)
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO auth.sessions
                        (user_id, session_token, last_login, last_seen_dt, expires_dt, updated_dt)
                    VALUES
                        (%s, %s, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, %s, CURRENT_TIMESTAMP)
                """, (user_id, token, exp))
            conn.commit()

            return {
                "success": True,
                "token": token,
                "user": {"email": u_email, "client_id": client_id, "role": role},
            }
        except Exception as e:
            _safe_rollback(conn)
            logger.error(f"issue_internal_session error: {e}")
            return {"success": False, "error": "Failed to create session"}
        finally:
            self.db.put_connection(conn)



    # -------- Complete setup: create USERS row after invite --------
    async def complete_setup(self, token: str, new_password: str) -> dict:
        """
        Redeem an invite token and finalize account setup.

        - Validates JWT (must have action='complete_setup').
        - Validates that the client invite is still active and email matches.
        - Inserts user into `auth.users` with bcrypt hash.
        - Assigns admin role (first user for this client, invited by superadmin).
        - Clears invite metadata on `auth.clients`.
        - Returns the created user payload.
        """
        # Basic input checks
        if not token or not isinstance(token, str):
            return {"success": False, "error": "Missing token"}
        if not new_password or len(new_password.strip()) < 8:
            return {"success": False, "error": "Password must be at least 8 characters"}

        try:
            payload = pyjwt.decode(token, SECRET_KEY, algorithms=[JWT_ALGORITHM])
        except pyjwt.ExpiredSignatureError:
            return {"success": False, "error": "Token expired"}
        except Exception as e:
            logger.warning(f"Invalid token in complete_setup: {e}")
            return {"success": False, "error": "Invalid token"}

        if payload.get("action") != "complete_setup":
            return {"success": False, "error": "Invalid token action"}

        email = (payload.get("sub") or "").strip().lower()
        client_id = (payload.get("client_id") or "").strip()
        if not email or not client_id:
            return {"success": False, "error": "Malformed token"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) Validate invite still active and matches email
                cur.execute("""
                    SELECT contact_email, temp_pw_hash, invite_expires_at
                    FROM auth.clients
                    WHERE client_id = %s
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Client not found"}

                contact_email, _temp_pw_hash, invite_expires_at = row
                now = _utcnow()
                if not contact_email or contact_email.lower() != email:
                    return {"success": False, "error": "Invite/email mismatch"}
                if not invite_expires_at or invite_expires_at < now.replace(tzinfo=None):
                    return {"success": False, "error": "Invite has expired"}

                # 2) Insert user into auth.users
                hashed = bcrypt.hashpw(new_password.strip().encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
                cur.execute(
                    """
                    INSERT INTO auth.users (email, client_id, password_hash, is_active, mfa_enabled, updated_by)
                    VALUES (%s, %s, %s, TRUE, FALSE, %s)
                    RETURNING user_id
                    """,
                    (email, client_id, hashed, email)
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Failed to create user"}
                user_id = row[0]

                # 3) Role assignment moved to module-specific layer
                # Admin must assign roles via module UI (e.g., RxAsset admin panel)
                # Auth layer no longer depends on asset schema
                
                # LEGACY CODE (commented for reference):
                # Previously auto-assigned 'admin' role from asset.roles during invite setup
                # This created a cross-schema dependency that broke when asset schema was missing
                #
                # cur.execute("SELECT role_id FROM asset.roles WHERE lower(role_name) = lower(%s) LIMIT 1", ("admin",))
                # role_row = cur.fetchone()
                # if not role_row:
                #     return {"success": False, "error": "Admin role not found in asset.roles"}
                # role_id = role_row[0]
                #
                # cur.execute(
                #     """
                #     INSERT INTO asset.user_roles (user_id, role_id)
                #     VALUES (%s, %s)
                #     ON CONFLICT DO NOTHING
                #     """,
                #     (user_id, role_id)
                # )

                # 4) Invalidate invite
                cur.execute("""
                    UPDATE auth.clients
                    SET temp_pw_hash = NULL,
                        invite_expires_at = NULL
                    WHERE client_id = %s
                """, (client_id,))

            conn.commit()

            # 5) Return created user payload
            return {
                "success": True,
                "user": {
                    "email": email,
                    "client_id": client_id,
                    "role": None,  # Role assigned separately via module admin
                },
            }

        except IntegrityError:
            _safe_rollback(conn)
            # Likely duplicate user/email
            return {"success": False, "error": "A user with this email/client_id already exists"}
        except Exception as e:
            _safe_rollback(conn)
            logger.error(f"complete_setup error: {e}")
            return {"success": False, "error": "Failed to complete account setup"}
        finally:
            self.db.put_connection(conn)


    def request_password_reset(self, email: str, base_url: str | None = None) -> dict:
        """
        If email exists: create a hashed token row and email a reset link.
        If not: 404 message. If rate-limited: 429 message.
        NOTE: Does not store or use requester IP.
        """
        email = (email or "").strip().lower()
        if not email:
            return {"ok": False, "found": False, "message": "Email is required."}

        conn = self.db.get_connection()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                # 1) user lookup
                cur.execute("SELECT user_id, email FROM auth.users WHERE lower(email) = %s", (email,))
                user = cur.fetchone()
                if not user:
                    return {"ok": False, "found": False, "message": "Email not found. Please sign up."}

                # 2) rate-limit (sliding window)
                now = _utcnow()
                cutoff_time = now - dt.timedelta(minutes=RESET_REQ_LIMIT_WINDOW_MIN)
                cur.execute("""
                    SELECT created_dt
                    FROM auth.password_reset
                    WHERE user_id = %s
                    AND created_dt > %s
                    ORDER BY created_dt ASC
                """, (user["user_id"], cutoff_time))
                requests_in_window = cur.fetchall()

                if len(requests_in_window) >= RESET_REQ_LIMIT_COUNT:
                    # Calculate when oldest request falls off the window
                    oldest_request = requests_in_window[0]["created_dt"]
                    # Handle timezone-naive timestamps from DB
                    if oldest_request.tzinfo is None:
                        oldest_request = oldest_request.replace(tzinfo=dt.timezone.utc)
                    retry_at = oldest_request + dt.timedelta(minutes=RESET_REQ_LIMIT_WINDOW_MIN)
                    retry_after_seconds = max(0, int((retry_at - now).total_seconds()))
                    retry_after_minutes = (retry_after_seconds + 59) // 60  # Round up to nearest minute

                    return {
                        "ok": False,
                        "found": True,
                        "message": f"Too many requests. Try again in {retry_after_minutes} minute{'s' if retry_after_minutes != 1 else ''}.",
                        "retry_after_seconds": retry_after_seconds
                    }

                # 3) one-time token (store only hash)
                token = new_token()
                token_hash = hash_token(token)
                expires_at = (_utcnow() + dt.timedelta(minutes=RESET_TOKEN_TTL_MIN)).replace(tzinfo=None)

                cur.execute("""
                    INSERT INTO auth.password_reset (user_id, token_hash, expires_dt)
                    VALUES (%s, %s, %s)
                    RETURNING reset_id
                """, (user["user_id"], token_hash, expires_at))

            conn.commit()
        except Exception:
            _safe_rollback(conn)
            raise
        finally:
            self.db.put_connection(conn)

        # 4) Email the clickable link (best-effort). Token is URL-safe already.
        if base_url:
            try:
                reset_url = f"{base_url.rstrip('/')}/reset-password?token={token}"
                self._send_reset_email(user["email"], reset_url, ttl_min=RESET_TOKEN_TTL_MIN)
            except Exception:
                logger.exception("forgot-password: email send failed")

        # Return ok + (optionally) the token if caller wants to craft the link instead.
        return {
            "ok": True,
            "found": True,
            "message": "We’ve sent you a password reset link.",
            "token": token if not base_url else None
        }
   
    def _send_reset_email(self, to_email: str, reset_url: str, ttl_min: int = 30) -> None:
        subject = "Reset your password"
        body = (
            "We received a request to reset your password.\n\n"
            f"Click the link below to set a new password (valid for {ttl_min} minutes):\n"
            f"{reset_url}\n\n"
            "If you didn’t request this, just ignore this email."
        )
        # Use your working Gmail helper
        try:
            send_email(subject, body, to_email=to_email)
        except Exception:
            # swallow; don't break the request
            logger.exception("forgot-password: send_email failed")


    def reset_password(self, token: str, new_password: str) -> dict:
        """
        Verify a plaintext token, ensure not expired/used, set user's bcrypt password,
        and mark the token used. Consumes all outstanding tokens for that user.
        """
        token = (token or "").strip()
        pw = (new_password or "").strip()
        if not token or not pw:
            return {"ok": False, "message": "Token and password are required."}
        if len(pw) < 8:
            return {"ok": False, "message": "Password must be at least 8 characters."}

        token_hash = hash_token(token)

        conn = self.db.get_connection()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                # 1) find token row
                cur.execute("""
                    SELECT reset_id, user_id, expires_dt, used_dt
                    FROM auth.password_reset
                    WHERE token_hash = %s
                    LIMIT 1
                """, (token_hash,))
                row = cur.fetchone()
                if not row:
                    return {"ok": False, "message": "Invalid or unknown token."}

                # 2) validity checks
                if row["used_dt"] is not None:
                    return {"ok": False, "message": "This reset link has already been used."}
                # expires_at is TIMESTAMP (naive). Compare to DB now() to avoid tz issues:
                cur.execute("SELECT (now() > %s) AS is_expired", (row["expires_dt"],))
                if (cur.fetchone() or {}).get("is_expired"):
                    return {"ok": False, "message": "This reset link has expired."}

                # 3) get user email and current password hash for audit trail
                cur.execute("""
                    SELECT email, password_hash FROM auth.users WHERE user_id = %s
                """, (row["user_id"],))
                user_row = cur.fetchone()
                user_email = user_row["email"] if user_row else None
                current_hash = user_row["password_hash"] if user_row else None

                # 4) check password history (prevent reuse of recent passwords)
                from Backend.services.password_service import check_password_history, save_password_to_history
                if check_password_history(row["user_id"], pw, cur):
                    return {"ok": False, "message": "Cannot reuse a recent password. Please choose a different password."}

                # 5) save current password to history before changing
                if current_hash:
                    save_password_to_history(row["user_id"], current_hash, user_email or 'system', cur)

                # 6) update user password, track when it was changed and by whom
                # Also clear any account lockout (user proved identity via email)
                hashed = bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
                cur.execute("""
                    UPDATE auth.users
                    SET password_hash = %s,
                        password_set_dt = now(),
                        password_changed_at = now(),
                        updated_by = %s,
                        failed_attempts = 0,
                        locked_until = NULL
                    WHERE user_id = %s
                """, (hashed, user_email, row["user_id"]))

                # 7) consume this token + all other outstanding tokens for the user
                # (includes both 'forgot' and 'expired' token types)
                cur.execute("""
                    UPDATE auth.password_reset
                    SET used_dt = now()
                    WHERE user_id = %s AND used_dt IS NULL
                """, (row["user_id"],))

            conn.commit()

            # 8) Send notification email about password change
            if user_email:
                try:
                    subject = "Your password has been reset"
                    body = f"""Hello,

Your password for your account ({user_email}) has been successfully reset.

If you did not make this change, please contact support immediately.

This is an automated security notification.
"""
                    send_email(subject, body, to_email=user_email)
                    logger.info(f"Password reset notification sent to {user_email}")
                except Exception as email_err:
                    logger.warning(f"Failed to send password reset notification: {email_err}")
                    # Don't fail the reset if notification fails

            return {"ok": True, "message": "Password updated. You can now log in."}
        except Exception as e:
            _safe_rollback(conn)
            return {"ok": False, "message": "Server error."}
        finally:
            self.db.put_connection(conn)


    async def register_user(self, email: str, client_id: int | str, password: str) -> dict:
        """
        Create a user in auth.users.
        Accepts client_id as int or client_code as string - both are verified against database.
        Role assignment is handled separately by module-specific admin actions.
        Returns {"success": True} or {"success": False, "error": "..."}.
        """
        e = (email or "").strip().lower()

        if not e or client_id is None or not password:
            return {"success": False, "error": "missing_fields"}

        try:
            pw_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        except Exception as e:
            logger.error(f"BCRYPT ERROR: {repr(e)}")
            return {"success": False, "error": "hash_failed"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) Resolve and verify client - accepts client_id (int) or client_code (string)
                client_id_int = None

                # Try to parse as int first (handles both int and numeric string like "1")
                try:
                    client_id_int = int(client_id)
                    cur.execute("SELECT client_id FROM auth.clients WHERE client_id = %s", (client_id_int,))
                except (ValueError, TypeError):
                    # Not an int - treat as client_code string
                    client_code = str(client_id).strip()
                    cur.execute("SELECT client_id FROM auth.clients WHERE client_code = %s", (client_code,))

                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": f"client_not_found:{client_id}"}
                client_id_int = row[0]  # Get verified client_id from database

                # 2) Insert user into auth.users (email unique)
                cur.execute(
                    """
                    INSERT INTO auth.users (client_id, email, password_hash, is_active, mfa_enabled, updated_by, password_changed_at)
                    VALUES (%s, %s, %s, TRUE, FALSE, %s, NOW())
                    ON CONFLICT (email) DO NOTHING
                    RETURNING user_id
                    """,
                    (client_id_int, e, pw_hash, e),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "user_already_exists"}
                user_id = row[0]

                # Note: No role is assigned here — an admin must assign roles
                # via the module-specific admin UI (e.g. RxAsset).

            conn.commit()
            return {"success": True}

        except Exception as ex:
            _safe_rollback(conn)
            logger.error(f"register_user error: {ex}")
            return {"success": False, "error": "Failed to register user"}
        finally:
            self.db.put_connection(conn)




    # -------- Login (now actually a method on UserService) --------
    async def login_user(self, email, password) -> dict:
        e = (email or "").strip().lower()
        pwd = (password or "")

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT user_id, client_id, email, password_hash, auth_method, is_active
                    FROM auth.users
                    WHERE lower(email) = %s
                    LIMIT 1
                """, (e,))
                row = cur.fetchone()

            if not row:
                return {"success": False, "error": "user_not_found"}

            user_id, client_id, db_email, pw_hash, auth_method, is_active = row

            if not is_active:
                return {
                    "success": False,
                    "error": "account_inactive",
                    "message": "Your account is inactive. Contact your administrator.",
                }

            # Reject SSO-only users trying password login
            if auth_method == "oauth2" and not pw_hash:
                return {
                    "success": False,
                    "error": "sso_only",
                    "message": "This account uses SSO. Please sign in with your provider.",
                }

            # 👉 2) verify in Python using bcrypt
            if not pw_hash:
                return {"success": False, "error": "no_password_set"}

            ok = False
            try:
                ok = bcrypt.checkpw(pwd.encode("utf-8"), pw_hash.encode("utf-8"))
            except Exception as e:
                logger.warning(f"bcrypt.checkpw failed: {e}")
                ok = False

            if not ok:
                return {"success": False, "error": "bad_password"}

            # Generate a short-lived pending token for MFA flow
            # This token is replaced by the full session token after MFA verification
            # 10-minute expiry matches the MFA session window (5 min) with buffer
            now = _utcnow()
            exp = now + dt.timedelta(minutes=10)
            payload = {
                "sub": e,
                "user_id": user_id,
                "email": e,
                "client_id": client_id,
                "iat": int(now.timestamp()),
                "exp": int(exp.timestamp()),
                "iss": JWT_ISSUER,
                "aud": JWT_AUDIENCE,
                "pending": True,  # Mark as pending (pre-MFA) token
            }
            token = pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)
            if isinstance(token, bytes):
                token = token.decode("utf-8")
            return {"success": True, "token": token}

        except Exception as ex:
            _safe_rollback(conn)
            logger.error(f"login_user error: {ex}")
            return {"success": False, "error": "Login failed"}
        finally:
            self.db.put_connection(conn)


    @staticmethod
    def verify_jwt(token: str) -> dict:
        return pyjwt.decode(
            token,
            SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            audience=JWT_AUDIENCE,        
            issuer=JWT_ISSUER,  
            options={"require": ["exp", "iat", "aud", "iss"]},
            leeway=300,
        )

    def get_user_context(self, email: str) -> Optional[dict]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # Role assignment moved to module-specific layer (RxAsset)
                # Auth layer only returns basic user info
                cur.execute("""
                    SELECT
                    u.email,
                    u.client_id
                    FROM auth.users u
                    WHERE lower(u.email) = lower(%s)
                    LIMIT 1
                """, (email,))
                row = cur.fetchone()
                if not row:
                    return None

                email_, client_id = row
                role = None  # Modules should fetch their own roles
                
                # LEGACY CODE (commented for reference):
                # Previously used LEFT JOINs to asset.user_roles/asset.roles
                # This created a cross-schema dependency
                #
                # cur.execute("""
                #     SELECT
                #     u.email,
                #     COALESCE(r.role_name, 'Technician') AS role_name,
                #     u.client_id
                #     FROM auth.users u
                #     LEFT JOIN asset.user_roles ur ON ur.user_id = u.user_id
                #     LEFT JOIN asset.roles r       ON r.role_id = ur.role_id
                #     WHERE lower(u.email) = lower(%s)
                #     LIMIT 1
                # """, (email,))
                # row = cur.fetchone()
                # if not row:
                #     return None
                # email_, role_name, client_id = row
                # role = (role_name or 'Technician').lower()
                   
                cur.execute("""
                            SELECT client_code
                            FROM auth.clients
                            WHERE client_id = %s
                            LIMIT 1 
                            """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return None
                (client_code,) = row

                # Facility permissions moved to module-specific layer
                # Auth layer no longer depends on legacy schema
                # Modules should fetch their own facility permissions
                
                # LEGACY CODE (commented for reference):
                # Previously queried legacy.manager_facilities with auth.facility JOIN
                # This created a cross-schema dependency on legacy schema
                # Module-specific endpoints should now handle facility permissions
                #
                # cur.execute("""
                #     SELECT 
                #         COALESCE(f.facility_code, NULLIF(TRIM(mf.facility_id), '')) AS facility_key,
                #         COALESCE(mf.can_transfer, false),
                #         COALESCE(mf.can_archive,  false),
                #         COALESCE(mf.can_asset_add, false),
                #         COALESCE(mf.can_asset_approve, false)
                #     FROM legacy.manager_facilities mf
                #     LEFT JOIN auth.facility f
                #         ON lower(f.facility_code) = lower(NULLIF(TRIM(mf.facility_id), ''))
                #     WHERE lower(mf.email) = lower(%s)
                # """, (email_,))
                # rows = cur.fetchall() or []
                #
                # facilities        = [r[0] for r in rows if r[0]]
                # can_transfer      = any(r[1] for r in rows)
                # can_archive       = any(r[2] for r in rows)
                # can_asset_add     = any(r[3] for r in rows)
                # can_asset_approve = any(r[4] for r in rows)

                return {
                    "email": email_,
                    "role": role,
                    "client_id": client_code,
                    "manager_facilities": [],
                    "can_transfer": False,
                    "can_archive": False,
                    "can_asset_add": False,
                    "can_asset_approve": False,
                }
        finally:
            self.db.put_connection(conn)

