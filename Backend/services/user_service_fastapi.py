import datetime as dt
import asyncio
import hashlib
import bcrypt
import jwt as pyjwt  # or import jwt, but be consistent
import base64, secrets
from typing import Any, Dict, List, Optional
import os
import smtplib
import mimetypes
import string
from psycopg2.extras import RealDictCursor
from email.mime.text import MIMEText

from Backend.modules.common.config import (
    SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE, utcnow
)

RESET_TOKEN_TTL_MIN = 30
RESET_REQ_LIMIT_COUNT = 3
RESET_REQ_LIMIT_WINDOW = "15 minutes" 

def _utcnow() -> dt.datetime:
    # timezone-aware UTC
    return dt.datetime.now(dt.timezone.utc)

def _gen_temp_password(length: int = 10) -> str:
        alphabet = string.ascii_letters + string.digits
        return "".join(secrets.choice(alphabet) for _ in range(length))

def send_email(subject, message, to_email=None):
    # Read everything from .env
    smtp_server = os.getenv('SMTP_HOST', 'smtp.gmail.com')
    smtp_port = int(os.getenv('SMTP_PORT', '587'))
    from_email = os.getenv('SMTP_USER')  # sender address
    password = os.getenv('SMTP_PASSWORD')  # 🔐 app password from .env

    if not from_email or not password:
        print("[EMAIL] Missing SMTP_USER or SMTP_PASSWORD in environment!")
        return

    if not to_email:
        to_email = from_email  # default to self for testing

    print("Preparing to send email...")
    print(f"SMTP: {smtp_server}:{smtp_port}")
    print(f"From: {from_email}, To: {to_email}, Subject: {subject}")

    msg = MIMEText(message)
    msg['Subject'] = subject
    msg['From'] = from_email
    msg['To'] = to_email

    try:
        with smtplib.SMTP(smtp_server, smtp_port) as server:
            server.set_debuglevel(1)  # prints SMTP conversation to console
            use_tls = os.getenv("SMTP_USE_TLS", "true").lower() == "true"
            if use_tls:
                server.starttls()
            server.login(from_email, password)
            server.send_message(msg)
            print("✅ Email sent successfully!")
    except Exception as e:
        print(f"❌ Error sending email: {e}")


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
                        FROM common.clients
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
        expires_at = dt.datetime.utcnow() + dt.timedelta(hours=24)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # Upsert client + invite metadata on clients table
                cur.execute("""
                    INSERT INTO clients (client_id, client_name, contact_email, temp_pw_hash, invite_expires_at)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (client_id) DO UPDATE
                    SET client_name = EXCLUDED.client_name,
                        contact_email = EXCLUDED.contact_email,
                        temp_pw_hash = EXCLUDED.temp_pw_hash,
                        invite_expires_at = EXCLUDED.invite_expires_at
                """, (client_id, client_name, email, hpw, expires_at))
            conn.commit()
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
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
               # f"Temporary password: {temp_pw}\n"
                f"Set your own password here (valid 24h):\n{reset_url}\n\n"
                f"If you did not expect this, please ignore this email."
            )
            send_email(subject, body, to_email=email)
        except Exception as e:
            print("Invite email failed:", e)

        return {"success": True, "client_id": client_id, "email": email}

    
    # -------- Email OTP (for MFA or passwordless) --------
    async def create_email_otp(self, email: str, ttl_seconds: int = 600) -> dict:
        """
        Generate a 6-digit OTP, store its bcrypt hash for the user_id tied to 'email',
        throttle to 60s using last_sent_dt, and email (or log) the code.
        """
        email_l = (email or "").lower().strip()
        if not email_l:
            return {"success": False, "error": "missing_email"}

        # naive UTC to match 'timestamp without time zone'
        now_utc_naive = dt.datetime.utcnow().replace(tzinfo=None)
        code = f"{secrets.randbelow(1_000_000):06d}"
        code_hash = bcrypt.hashpw(code.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        expires_dt = now_utc_naive + dt.timedelta(seconds=ttl_seconds)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # map email -> user_id
                cur.execute("SELECT user_id FROM common.users WHERE lower(email)=%s", (email_l,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "unknown_user"}
                user_id = row[0]

                # throttle (60s since last_sent_dt)
                cur.execute("""
                    SELECT last_sent_dt
                    FROM common.email_otp
                    WHERE user_id=%s
                    ORDER BY otp_id DESC
                    LIMIT 1
                """, (user_id,))
                r = cur.fetchone()
                if r and r[0] and (now_utc_naive - r[0]).total_seconds() < 60:
                    return {"success": False, "error": "too_soon"}

                # keep one row per user: delete old then insert new
                cur.execute("DELETE FROM common.email_otp WHERE user_id=%s", (user_id,))
                cur.execute("""
                    INSERT INTO common.email_otp
                        (user_id, code_hash, expires_dt, attempts, last_sent_dt, updated_dt)
                    VALUES (%s, %s, %s, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, (user_id, code_hash, expires_dt))
            conn.commit()
        finally:
            self.db.put_connection(conn)

        # DEV helper: log the OTP so you can test even if email isn't configured
        print(f"[MFA] OTP for {email_l}: {code}  (expires at {expires_dt})")

        # Send email (works if SMTP_APP_PASSWORD is set)
        try:
            send_email("Your verification code", f"Your code is {code}. It expires in 10 minutes.", to_email=email_l)
        except Exception as e:
            print("[MFA email] send failed:", e)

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

        now_utc_naive = dt.datetime.utcnow().replace(tzinfo=None)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # map email -> user_id
                cur.execute("SELECT user_id FROM common.users WHERE lower(email)=%s", (email_l,))
                r = cur.fetchone()
                if not r:
                    return {"success": False, "error": "unknown_user"}
                user_id = r[0]

                # fetch latest OTP row
                cur.execute("""
                    SELECT code_hash, expires_dt, attempts
                    FROM common.email_otp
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
                    cur.execute("DELETE FROM common.email_otp WHERE user_id=%s", (user_id,))
                    conn.commit()
                    return {"success": False, "error": "expired"}

                # compare using bcrypt
                if not bcrypt.checkpw(code.encode("utf-8"), db_hash.encode("utf-8")):
                    cur.execute("""
                        UPDATE common.email_otp
                        SET attempts = attempts + 1, updated_dt = CURRENT_TIMESTAMP
                        WHERE user_id=%s
                    """, (user_id,))
                    conn.commit()
                    return {"success": False, "error": "bad_code"}

                # success → consume OTP
                cur.execute("DELETE FROM common.email_otp WHERE user_id=%s", (user_id,))
                conn.commit()
                return {"success": True}
        finally:
            self.db.put_connection(conn)

    
    async def issue_internal_session(self, email: str, client_id: int) -> dict:
        u_email = (email or "").strip().lower()
        print("Printing from issue_internal_session the email and client_id:", email, client_id)
        if not u_email or not client_id:
            return {"success": False, "error": "Missing email/client_id"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # map email -> user_id (new schema lives in common.users)
                cur.execute("""
                    SELECT user_id
                    FROM common.users
                    WHERE lower(email) = %s
                    LIMIT 1
                """, (u_email,))
                r = cur.fetchone()
                if not r:
                    return {"success": False, "error": "user_not_found"}
                user_id = r[0]

                # get the user's top role via JOIN (Director > Manager > Technician)
                cur.execute("""
                    SELECT r.role_name
                    FROM asset.user_roles ur
                    JOIN asset.roles r ON r.role_id = ur.role_id
                    WHERE ur.user_id = %s
                    ORDER BY CASE r.role_name
                            WHEN 'Director'   THEN 3
                            WHEN 'Manager'    THEN 2
                            WHEN 'Technician' THEN 1
                            ELSE 0 END DESC
                    LIMIT 1
                """, (user_id,))
                rr = cur.fetchone()
                role = (rr[0] if rr else "Technician").lower()

            # issue JWT
            now = utcnow()
            exp = now + dt.timedelta(hours=12)
            payload = {
                "sub": u_email,
                "email": u_email,
                "client_id": client_id,
                "role": role,
                "iat": int(now.timestamp()),
                "exp": int(exp.timestamp()),
                "iss": JWT_ISSUER,
                "aud": JWT_AUDIENCE,
            }
            token = pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)
            if isinstance(token, bytes):
                token = token.decode("utf-8")

            # write to common.sessions (new schema/columns)
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO common.sessions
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
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)



    # -------- Complete setup: create USERS row after invite --------
    async def complete_setup(self, token: str, new_password: str) -> dict:
        """
        Redeem an invite token and finalize account setup.

        - Validates JWT (must have action='complete_setup').
        - Validates that the client invite is still active and email matches.
        - Inserts user into `users` with bcrypt hash.
        - Upserts 'admin' into `user_roles` (fills client_id if that column exists).
        - Clears invite metadata on `clients`.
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
        except Exception:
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
                    FROM clients
                    WHERE client_id = %s
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Client not found"}

                contact_email, _temp_pw_hash, invite_expires_at = row
                now = dt.datetime.utcnow()
                if not contact_email or contact_email.lower() != email:
                    return {"success": False, "error": "Invite/email mismatch"}
                if not invite_expires_at or invite_expires_at < now:
                    return {"success": False, "error": "Invite has expired"}

                # 2) Insert user (email/client_id/bcrypt hash)
                hashed = bcrypt.hashpw(new_password.strip().encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
                cur.execute(
                    "INSERT INTO users (email, client_id, password) VALUES (%s, %s, %s)",
                    (email, client_id, hashed)
                )

                # 3) Upsert admin role (detect whether user_roles has client_id column)
                cur.execute("""
                    SELECT EXISTS (
                        SELECT 1
                        FROM information_schema.columns
                        WHERE table_name = 'user_roles' AND column_name = 'client_id'
                    )
                """)
                has_client_id_col = bool(cur.fetchone()[0])

                if has_client_id_col:
                    # Assumes UNIQUE(email) or equivalent ON CONFLICT target by email.
                    cur.execute("""
                        INSERT INTO user_roles (email, client_id, role)
                        VALUES (%s, %s, %s)
                        ON CONFLICT (email) DO UPDATE
                        SET role = EXCLUDED.role
                    """, (email, client_id, "admin"))
                else:
                    cur.execute("""
                        INSERT INTO user_roles (email, role)
                        VALUES (%s, %s)
                        ON CONFLICT (email) DO UPDATE
                        SET role = EXCLUDED.role
                    """, (email, "admin"))

                # 4) Invalidate invite
                cur.execute("""
                    UPDATE clients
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
                    "role": "admin",
                },
            }

        except psycopg2.IntegrityError:
            conn.rollback()
            # Likely duplicate user/email
            return {"success": False, "error": "A user with this email/client_id already exists"}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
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
                cur.execute("SELECT user_id, email FROM common.users WHERE lower(email) = %s", (email,))
                user = cur.fetchone()
                if not user:
                    return {"ok": False, "found": False, "message": "Email not found. Please sign up."}

                # 2) rate-limit (uses created_at TIMESTAMP column)
                cur.execute(f"""
                    SELECT COUNT(*) AS cnt
                    FROM common.password_reset
                    WHERE user_id = %s
                    AND created_dt > (now() - interval '{RESET_REQ_LIMIT_WINDOW}')
                """, (user["user_id"],))
                if (cur.fetchone() or {}).get("cnt", 0) >= RESET_REQ_LIMIT_COUNT:
                    return {"ok": False, "found": True, "message": "Too many requests. Try again later."}

                # 3) one-time token (store only hash)
                token = new_token()
                token_hash = hash_token(token)
                expires_at = (_utcnow() + dt.timedelta(minutes=RESET_TOKEN_TTL_MIN)).replace(tzinfo=None)

                cur.execute("""
                    INSERT INTO common.password_reset (user_id, token_hash, expires_dt)
                    VALUES (%s, %s, %s)
                    RETURNING reset_id
                """, (user["user_id"], token_hash, expires_at))

            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            self.db.put_connection(conn)

        # 4) Email the clickable link (best-effort). Token is URL-safe already.
        if base_url:
            try:
                reset_url = f"{base_url.rstrip('/')}/reset-password?token={token}"
                self._send_reset_email(user["email"], reset_url, ttl_min=RESET_TOKEN_TTL_MIN)
            except Exception:
                import logging
                logging.getLogger(__name__).exception("forgot-password: email send failed")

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
            import logging
            logging.getLogger(__name__).exception("forgot-password: send_email failed")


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
                    FROM common.password_reset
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

                # 3) update user password
                hashed = bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
                cur.execute("UPDATE common.users SET password_hash = %s WHERE user_id = %s", (hashed, row["user_id"]))

                # 4) consume this token + optionally any other outstanding tokens for the user
                cur.execute("""
                    UPDATE common.password_reset
                    SET used_dt = now()
                    WHERE user_id = %s AND used_dt IS NULL
                """, (row["user_id"],))

            conn.commit()
            return {"ok": True, "message": "Password updated. You can now log in."}
        except Exception as e:
            conn.rollback()
            return {"ok": False, "message": "Server error."}
        finally:
            self.db.put_connection(conn)


    async def register_user(self, email: str, client_id: int, password: str) -> dict:
        """
        Create a user in common.users and ensure they have a role in asset.user_roles.
        Returns {"success": True} or {"success": False, "error": "..."}.
        """
        e = (email or "").strip().lower()

        if not e or client_id is None or not password:
            return {"success": False, "error": "missing_fields"}

        try:
            client_id_int = int(client_id)
        except Exception:
            return {"success": False, "error": "invalid_client_id"}

        try:
            pw_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        except Exception as e:
            print("BCRYPT ERROR:", repr(e))
            return {"success": False, "error": "hash_failed"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) Ensure client exists
                cur.execute("SELECT 1 FROM common.clients WHERE client_id=%s", (client_id_int,))
                if not cur.fetchone():
                    return {"success": False, "error": f"client_not_found:{client_id_int}"}

                # 2) Insert user into common.users (email unique)
                cur.execute(
                    """
                    INSERT INTO common.users (client_id, email, password_hash, is_active, mfa_enabled)
                    VALUES (%s, %s, %s, TRUE, FALSE)
                    ON CONFLICT (email) DO NOTHING
                    RETURNING user_id
                    """,
                    (client_id_int, e, pw_hash),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "user_already_exists"}
                user_id = row[0]

                # 3) Ensure role exists (default: Technician). Adjust if you want Manager.
                cur.execute("SELECT role_id FROM asset.roles WHERE lower(role_name)=lower(%s) LIMIT 1", ("Technician",))
                rr = cur.fetchone()
                if not rr:
                    return {"success": False, "error": "roles_table_missing_technician"}
                role_id = rr[0]

                # 4) Insert into asset.user_roles
                cur.execute(
                    """
                    INSERT INTO asset.user_roles (user_id, role_id)
                    VALUES (%s, %s)
                    ON CONFLICT DO NOTHING
                    """,
                    (user_id, role_id),
                )

            conn.commit()
            return {"success": True}

        except Exception as ex:
            conn.rollback()
            return {"success": False, "error": str(ex)}
        finally:
            self.db.put_connection(conn)




    # -------- Login (now actually a method on UserService) --------
    async def login_user(self, email, password) -> dict:
        e = (email or "").strip().lower()
        pwd = (password or "")

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # IMPORTANT: use common.users and password_hash + crypt()
                cur.execute("""
                    SELECT client_id, email, password_hash
                    FROM common.users
                    WHERE lower(email) = %s
                    AND is_active = TRUE
                    LIMIT 1
                """, (e,))
                row = cur.fetchone()

            if not row:
                return {"success": False, "error": "user_not_found"} 

            client_id, db_email, pw_hash = row
                   
            '''cur.execute("""
                            SELECT client_code
                            FROM common.clients
                            WHERE client_id = %s
                            LIMIT 1 
                            """, (client_id,))
            row = cur.fetchone()
            if not row:
                return []
            (client_code,) = row
            print("printing client code", client_code) '''
            
            # 👉 2) verify in Python using bcrypt
            if not pw_hash:
                return {"success": False, "error": "no_password_set"}

            ok = False
            try:
                ok = bcrypt.checkpw(pwd.encode("utf-8"), pw_hash.encode("utf-8"))
            except Exception:
                ok = False

            if not ok:
                return {"success": False, "error": "bad_password"}

            now = utcnow()
            exp = now + dt.timedelta(hours=24)
            payload = {
                "email": e,
                "client_id": client_id,
                "iat": int(now.timestamp()),
                "exp": int(exp.timestamp()),
                "iss": JWT_ISSUER,
                "aud": JWT_AUDIENCE,
            }
            token = pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)
            if isinstance(token, bytes):
                token = token.decode("utf-8")
            return {"success": True, "token": token}

        except Exception as ex:
            conn.rollback()
            return {"success": False, "error": str(ex)}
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
                # role + client_id (join via user_id → role_id)
                cur.execute("""
                    SELECT
                    u.email,
                    COALESCE(r.role_name, 'Technician') AS role_name,
                    u.client_id
                    FROM common.users u
                    LEFT JOIN asset.user_roles ur ON ur.user_id = u.user_id
                    LEFT JOIN asset.roles r       ON r.role_id = ur.role_id
                    WHERE lower(u.email) = lower(%s)
                    LIMIT 1
                """, (email,))
                row = cur.fetchone()
                if not row:
                    return None

                email_, role_name, client_id = row
                print("Printing email, rolename, client id", email, role_name, client_id)
                role = (role_name or 'Technician').lower()
                #client_str = str(client_value)
                print("printing client_value and type:", client_id, type(client_id))
                #print("Printing client_str:", client_str)
                   
                cur.execute("""
                            SELECT client_code
                            FROM common.clients
                            WHERE client_id = %s
                            LIMIT 1 
                            """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return []                    
                (client_code,) = row
                print("printing client code", client_code)

                # manager/technician facility permissions (per-email flags)
                cur.execute("""
                    SELECT 
                        COALESCE(f.facility_code, NULLIF(TRIM(mf.facility_id), '')) AS facility_key,
                        COALESCE(mf.can_transfer, false),
                        COALESCE(mf.can_archive,  false),
                        COALESCE(mf.can_asset_add, false),
                        COALESCE(mf.can_asset_approve, false)
                    FROM legacy.manager_facilities mf
                    LEFT JOIN common.facility f
                        ON lower(f.facility_code) = lower(NULLIF(TRIM(mf.facility_id), ''))
                    WHERE lower(mf.email) = lower(%s)
                """, (email_,))
                rows = cur.fetchall() or []

                facilities        = [r[0] for r in rows if r[0]]
                can_transfer      = any(r[1] for r in rows)
                can_archive       = any(r[2] for r in rows)
                can_asset_add     = any(r[3] for r in rows)
                can_asset_approve = any(r[4] for r in rows)

                return {
                    "email": email_,
                    "role": role,
                    "client_id": client_code,
                    "manager_facilities": facilities,
                    "can_transfer": can_transfer,
                    "can_archive": can_archive,
                    "can_asset_add": can_asset_add,
                    "can_asset_approve": can_asset_approve,
                }
        finally:
            self.db.put_connection(conn)



    async def list_managers_with_prefs(self, client_id) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT
                    u.email,
                    COALESCE(BOOL_OR(mf.can_transfer), false)       AS can_transfer,
                    COALESCE(BOOL_OR(mf.can_archive),  false)       AS can_archive,
                    COALESCE(BOOL_OR(mf.can_asset_add), false)      AS can_asset_add,
                    COALESCE(BOOL_OR(mf.can_asset_approve), false)  AS can_asset_approve,
                    COALESCE(
                        ARRAY_AGG(NULLIF(TRIM(mf.facility_id), '') ORDER BY mf.facility_id)
                        FILTER (WHERE NULLIF(TRIM(mf.facility_id), '') IS NOT NULL),
                        ARRAY[]::text[]
                    ) AS facilities
                    FROM common.users u
                    JOIN asset.user_roles ur ON ur.user_id = u.user_id
                    JOIN asset.roles r       ON r.role_id = ur.role_id
                    LEFT JOIN legacy.manager_facilities mf ON lower(mf.email) = lower(u.email)
                    WHERE u.client_id = %s
                    AND lower(r.role_name) = 'manager'
                    GROUP BY u.email
                    ORDER BY u.email
                """, (client_id,))
                rows = cur.fetchall()
                return {
                    "managers": [
                        {
                            "email": r[0],
                            "can_transfer":      bool(r[1]),
                            "can_archive":       bool(r[2]),
                            "can_asset_add":     bool(r[3]),
                            "can_asset_approve": bool(r[4]),
                            "facilities":        list(r[5] or []),
                        } for r in rows
                    ]
                }
        finally:
            self.db.put_connection(conn)