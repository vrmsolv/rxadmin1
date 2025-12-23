import asyncio
from contextvars import ContextVar
import hashlib
import json
import os
import smtplib
import mimetypes
from typing import Any, Dict, List, Optional

import psycopg2
from psycopg2 import pool
from psycopg2.extras import RealDictCursor

import bcrypt
import base64, secrets
import string
from psycopg2.extras import execute_values

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import MetaData
from sqlalchemy.dialects.postgresql import insert as pg_insert  # for UPSERT
from sqlalchemy import select, func, text
import sqlalchemy as sa  
from dotenv import load_dotenv

import datetime as dt 
UTC = dt.timezone.utc
def _utcnow():
    return dt.datetime.now(UTC)

import jwt as pyjwt
import tornado.ioloop
from tornado.ioloop import IOLoop
from tornado.options import options
from email.mime.text import MIMEText

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB hard cap
APP_ROOT    = os.path.dirname(os.path.abspath(__file__))
STATIC_ROOT = os.path.join(APP_ROOT, "static")
BASE_UPLOAD_PATH = os.path.join(STATIC_ROOT, "uploads")
STAGING_UPLOAD_PATH = os.path.join(STATIC_ROOT, "uploads_staging")

RESET_TOKEN_TTL_MIN = 30
RESET_REQ_LIMIT_COUNT = 3
RESET_REQ_LIMIT_WINDOW = "15 minutes" 

# Configuration
load_dotenv()
SECRET_KEY = os.getenv("SECRET_KEY", "super_secret_cookie_key_123")
JWT_ALGORITHM = "HS256"
JWT_ISSUER = os.getenv("JWT_ISSUER", "rxmass")
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "rxmass-users")

_current_conn = ContextVar("current_conn", default=None)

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
# === Async SQLAlchemy registry (coexists with psycopg2) =====================

ASSET_DB_URL = (
    f"postgresql+asyncpg://{os.getenv('ASSET_DB_USER','postgres')}:"
    f"{os.getenv('ASSET_DB_PASSWORD','postgres')}@"
    f"{os.getenv('ASSET_DB_HOST','localhost')}:"
    f"{os.getenv('ASSET_DB_PORT','5432')}/"
    f"{os.getenv('ASSET_DB_NAME','RxAsset')}"
)
ASSET_DB_SCHEMAS = [s.strip() for s in os.getenv("ASSET_DB_SCHEMAS", "common,asset").split(",") if s.strip()]

class AsyncDB:
    """
    Minimal async SQLA registry so you can write new methods in your teammate's style
    without touching existing psycopg2-based code.
    """
    def __init__(self):
        self.engine = create_async_engine(ASSET_DB_URL, echo=False, pool_pre_ping=True)
        self.Session = sessionmaker(self.engine, class_=AsyncSession, expire_on_commit=False)
        self.metadata = MetaData()
        self.t: Dict[str, Any] = {}  # registry of reflected tables (key: "schema.table")

    def session(self) -> AsyncSession:
        return self.Session()

    async def reflect_minimal(self):
        common_only = ["clients", "users", "email_otp", "sessions", "password_history", "password_reset"]
        asset_only  = ["user_roles", "roles"]

        async with self.engine.begin() as conn:
            # reflect the ‘common’ tables
            await conn.run_sync(
                lambda sync_conn: self.metadata.reflect(
                    bind=sync_conn,
                    schema="common",
                    only=common_only
                )
            )
            # reflect the ‘asset’ tables
            await conn.run_sync(
                lambda sync_conn: self.metadata.reflect(
                    bind=sync_conn,
                    schema="asset",
                    only=asset_only
                )
            )

        # build the “schema.table” → Table registry
        self.t = {}
        for (schema, table) in [("common", t) for t in common_only] + [("asset", t) for t in asset_only]:
            key = f"{schema}.{table}"
            full_key = f"{schema}.{table}"
            tbl = self.metadata.tables.get(full_key)
            if tbl is not None:
                self.t[key] = tbl


# Single global you can import elsewhere if/when you want the async style
ASYNC_DB = AsyncDB()


class Database:
    def __init__(self):
        self.pool = psycopg2.pool.SimpleConnectionPool(
            1, 20,
            host=options.db_host,
            port=options.db_port,
            database=options.db_name,
            user=options.db_user,
            password=options.db_password
        )
        # DEBUG: print where we're connected
        conn = self.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT current_database(), current_user, inet_server_addr()::text, inet_server_port(),
                           current_setting('search_path')
                """)
                print("[DB]", cur.fetchone())
                cur.execute("""
                    SELECT nspname FROM pg_namespace
                    WHERE nspname IN ('common','asset') ORDER BY 1
                """)
                print("[DB] has schemas:", [r[0] for r in cur.fetchall()])
        finally:
            self.put_connection(conn)

    def get_connection(self):
        conn = self.pool.getconn()
        try:
            try:
                conn.rollback()
            except Exception:
                # if there's nothing to rollback, that's fine
                pass
            with conn.cursor() as cur:
                cur.execute("SET search_path TO common, asset, legacy, public")
            conn.commit()
        except Exception:
            # non-fatal; you'll just rely on default search_path
            pass
        return conn

    def put_connection(self, conn):
        self.pool.putconn(conn)

    async def fetch_one(self, sql, params=None)-> Optional[dict]:
        def _op(conn):
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(sql, params or {})
                return cur.fetchone()
        return await self._run_in_conn(_op)

    async def fetch_all(self, sql, params=None)-> List[dict]:
        def _op(conn):
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(sql, params or {})
                return cur.fetchall() or []
        return await self._run_in_conn(_op)

    async def execute(self, sql, params=None) -> int: 
        def _op(conn):
            with conn.cursor() as cur:
                cur.execute(sql, params or {})
                return cur.rowcount
        return await self._run_in_conn(_op)

    def transaction(self):
        db = self
        class _Txn:
            async def __aenter__(self_inner):
                self_inner.conn = db.get_connection()
                self_inner.token = _current_conn.set(self_inner.conn)
                return self_inner
            async def __aexit__(self_inner, exc_type, exc, tb):
                try:
                    if exc_type:
                        self_inner.conn.rollback()
                    else:
                        self_inner.conn.commit()
                finally:
                    _current_conn.reset(self_inner.token)
                    db.put_connection(self_inner.conn)
        return _Txn()

    async def _run_in_conn(self, fn):
        tx_conn = _current_conn.get()
        if tx_conn is not None:
            def _tx_op():
                return fn(tx_conn)
            return await asyncio.to_thread(_tx_op)

        def _op():
            conn = self.get_connection()
            try:
                result = fn(conn)
                conn.commit()
                return result
            except Exception:
                conn.rollback()
                raise
            finally:
                self.put_connection(conn)

        return await asyncio.to_thread(_op)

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

        return await tornado.ioloop.IOLoop.current().run_in_executor(None, _work)


    # -------- Invites: store email on CLIENTS, not USERS --------
    async def create_client_and_invite(self, client_id: str, client_name: str, email: str, base_url: str) -> dict:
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

    
    async def issue_internal_session(self, email: str, client_id: str) -> dict:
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
            now = _utcnow()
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
                cur.execute("SELECT id, email FROM public.users WHERE lower(email) = %s", (email,))
                user = cur.fetchone()
                if not user:
                    return {"ok": False, "found": False, "message": "Email not found. Please sign up."}

                # 2) rate-limit (uses created_at TIMESTAMP column)
                cur.execute(f"""
                    SELECT COUNT(*) AS cnt
                    FROM public.password_reset_tokens
                    WHERE user_id = %s
                    AND created_at > (now() - interval '{RESET_REQ_LIMIT_WINDOW}')
                """, (user["id"],))
                if (cur.fetchone() or {}).get("cnt", 0) >= RESET_REQ_LIMIT_COUNT:
                    return {"ok": False, "found": True, "message": "Too many requests. Try again later."}

                # 3) one-time token (store only hash)
                token = new_token()
                token_hash = hash_token(token)
                expires_at = (_utcnow() + dt.timedelta(minutes=RESET_TOKEN_TTL_MIN)).replace(tzinfo=None)

                cur.execute("""
                    INSERT INTO public.password_reset_tokens (user_id, token_hash, expires_at)
                    VALUES (%s, %s, %s)
                    RETURNING id
                """, (user["id"], token_hash, expires_at))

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
                    SELECT id, user_id, expires_at, used_at
                    FROM public.password_reset_tokens
                    WHERE token_hash = %s
                    LIMIT 1
                """, (token_hash,))
                row = cur.fetchone()
                if not row:
                    return {"ok": False, "message": "Invalid or unknown token."}

                # 2) validity checks
                if row["used_at"] is not None:
                    return {"ok": False, "message": "This reset link has already been used."}
                # expires_at is TIMESTAMP (naive). Compare to DB now() to avoid tz issues:
                cur.execute("SELECT (now() > %s) AS is_expired", (row["expires_at"],))
                if (cur.fetchone() or {}).get("is_expired"):
                    return {"ok": False, "message": "This reset link has expired."}

                # 3) update user password
                hashed = bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
                cur.execute("UPDATE public.users SET password = %s WHERE id = %s", (hashed, row["user_id"]))

                # 4) consume this token + optionally any other outstanding tokens for the user
                cur.execute("""
                    UPDATE public.password_reset_tokens
                    SET used_at = now()
                    WHERE user_id = %s AND used_at IS NULL
                """, (row["user_id"],))

            conn.commit()
            return {"ok": True, "message": "Password updated. You can now log in."}
        except Exception as e:
            conn.rollback()
            return {"ok": False, "message": "Server error."}
        finally:
            self.db.put_connection(conn)


    async def register_user(self, email: str, client_id: str, password: str) -> dict:
        """
        Create a user row, set a default role if none exists, and (optionally) enable MFA flag = false.
        Returns {"success": True} on success, or {"success": False, "error": "..."}.
        """
        e = (email or "").strip().lower()
        cid = (client_id or "").strip()
        pwd = (password or "")

        if not e or not cid or not pwd:
            return {"success": False, "error": "missing_fields"}

        try:
            pw_hash = bcrypt.hashpw(pwd.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        except Exception:
            return {"success": False, "error": "hash_failed"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) Ensure client exists
                cur.execute("SELECT 1 FROM clients WHERE client_id=%s", (cid,))
                if not cur.fetchone():
                    return {"success": False, "error": f"client_not_found:{cid}"}

                # 2) Insert user (email must be unique)
                cur.execute("""
                    INSERT INTO users (email, client_id, password, mfa_enabled, is_active)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (email) DO NOTHING
                    RETURNING email
                """, (e, cid, pw_hash, False, True))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "user_already_exists"}

                # 3) Ensure the user has a role (default to 'manager' – change if you want)
                cur.execute("""
                    INSERT INTO user_roles (email, client_id, role)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (email) DO NOTHING
                """, (e, cid, "manager"))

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

            now = _utcnow()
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
                        COALESCE(f.facility_code, mf.facility_id::text) AS facility_key,
                        COALESCE(mf.can_transfer, false),
                        COALESCE(mf.can_archive,  false),
                        COALESCE(mf.can_asset_add, false),
                        COALESCE(mf.can_asset_approve, false)
                    FROM legacy.manager_facilities mf
                    LEFT JOIN common.facilities f
                        ON f.facility_id = mf.facility_id   -- numeric FK → code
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
                        ARRAY_AGG(mf.facility_id ORDER BY mf.facility_id)
                        FILTER (WHERE mf.facility_id IS NOT NULL),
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
         
class AssetService:
    def __init__(self, db):
        self.db = db

    def _canon(self, v: Optional[str], required: bool = False) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        if s == "":
            return None if not required else ""
        if s.lower() in {"not available", "n/a", "na"}:
            return "Not Available"
        return s

    def _normalize_payload(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "client_id": raw.get("client_id"),
            "facility_id": self._canon(raw.get("facility_id"), required=True),
            "tag_number": self._canon(raw.get("tag_number"), required=True),
            "description": self._canon(raw.get("description")),
            "type_desc": self._canon(raw.get("type_desc")),
            "manufacturer_desc": self._canon(raw.get("manufacturer_desc")),
            "model_num": self._canon(raw.get("model_num")),
            "equ_model_name": self._canon(raw.get("equ_model_name")),
            "orig_manufacturer_desc": self._canon(raw.get("orig_manufacturer_desc")),
            "serial_num": self._canon(raw.get("serial_num"), required=True),
            "equ_status_desc": self._canon(raw.get("equ_status_desc")),
            "udi_code": self._canon(raw.get("udi_code"), required=True),
            "guid": self._canon(raw.get("guid"), required=True),
        }
    
    async def _get_user_roles_by_email(self, email: str):
        """
        Returns (user_id, client_id, [ {role_name, facility_id}, ... ])
        using common.users -> asset.user_roles -> asset.roles
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) get user_id from common.users
                cur.execute("""
                    SELECT user_id, client_id
                    FROM common.users
                    WHERE LOWER(email) = LOWER(%s)
                    LIMIT 1
                """, (email,))
                urow = cur.fetchone()
                if not urow:
                    return None, None, []

                user_id, client_id = urow

                # 2) get roles for that user_id
                cur.execute("""
                    SELECT r.role_name, ur.facility_id
                    FROM asset.user_roles ur
                    JOIN asset.roles r ON r.role_id = ur.role_id
                    WHERE ur.user_id = %s
                """, (user_id,))
                rows = cur.fetchall()
                roles = [
                    {"role_name": r[0], "facility_id": r[1]}
                    for r in rows
                ]
                return user_id, client_id, roles
        finally:
            self.db.put_connection(conn)


    # --- Facilities (used by /api/facilities) --
    async def get_facilities(self, client_id) -> list[dict]:
        def _work():
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    # 1) get real client_code for this client_id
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

                    # if your common.facility stores client_id (int) instead of code,
                    # then you can just use client_id here. I'll assume it's client_id.
                    cur.execute("""
                        SELECT facility_code, facility_name
                        FROM common.facility
                        WHERE client_id = %s
                        ORDER BY facility_code
                    """, (client_id,))
                    rows = cur.fetchall() or []

                    return [
                        {"facility_id": r[0], "facility_name": r[1]}
                        for r in rows
                    ]
            finally:
                self.db.put_connection(conn)
        return await IOLoop.current().run_in_executor(None, _work)

    # --- Core listing with ALL filters wired for the UI ---
    async def get_assets(
        self,
        client_id,            # <-- numeric (or at least the exact one from user)
        facility_ids=None,
        tag_number=None,
        type_desc=None,
        serial_num=None,
        model_num=None,
        manufacturer_desc=None,
        equ_status_desc=None,
        page=1,
        per_page=10,
    ) -> tuple[list[dict], int]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) resolve this client_id to the code actually stored in asset_mstr
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return [], 0
                (client_code,) = row  # e.g. 'masstcs', 'umms'

                # 2) build WHERE using that code
                where = ["client_id = %s", "is_archived = FALSE"]
                params = [client_code]
                count_params = [client_code]

                if facility_ids:
                    if len(facility_ids) == 1:
                        where.append("facility_id = %s")
                        params.append(facility_ids[0])
                        count_params.append(facility_ids[0])
                    else:
                        placeholders = ",".join(["%s"] * len(facility_ids))
                        where.append(f"facility_id IN ({placeholders})")
                        params.extend(facility_ids)
                        count_params.extend(facility_ids)

                if tag_number:
                    where.append("tag_number ILIKE %s")
                    like_val = f"%{tag_number}%"
                    params.append(like_val)
                    count_params.append(like_val)

                if type_desc:
                    where.append("type_desc = %s")
                    params.append(type_desc)
                    count_params.append(type_desc)

                if serial_num:
                    where.append("serial_num = %s")
                    params.append(serial_num)
                    count_params.append(serial_num)

                if model_num:
                    where.append("model_num = %s")
                    params.append(model_num)
                    count_params.append(model_num)

                if manufacturer_desc:
                    where.append("manufacturer_desc = %s")
                    params.append(manufacturer_desc)
                    count_params.append(manufacturer_desc)

                if equ_status_desc:
                    where.append("equ_status_desc = %s")
                    params.append(equ_status_desc)
                    count_params.append(equ_status_desc)

                where_sql = " AND ".join(where)

                # 3) total
                count_sql = f"SELECT COUNT(*) FROM asset_mstr WHERE {where_sql}"
                cur.execute(count_sql, count_params)
                total = cur.fetchone()[0]

                # 4) data
                data_sql = f"""
                    SELECT tag_number, description, type_desc, manufacturer_desc,
                        model_num, equ_model_name, orig_manufacturer_desc,
                        serial_num, equ_status_desc, facility_id, udi_code, guid
                    FROM asset_mstr
                    WHERE {where_sql}
                    ORDER BY tag_number
                    LIMIT %s OFFSET %s
                """
                params.extend([per_page, (page - 1) * per_page])
                cur.execute(data_sql, params)
                rows = cur.fetchall() or []

                assets = [
                    {
                        "tag_number": r[0],
                        "description": r[1],
                        "type_desc": r[2],
                        "manufacturer_desc": r[3],
                        "model_num": r[4],
                        "equ_model_name": r[5],
                        "orig_manufacturer_desc": r[6],
                        "serial_num": r[7],
                        "equ_status_desc": r[8],
                        "facility_id": r[9],
                        "udi_code": r[10],
                        "guid": r[11],
                    }
                    for r in rows
                ]
                return assets, total
        finally:
            self.db.put_connection(conn)

    # --- Single asset (used by details/edit) ---
    async def get_asset_by_tag_and_facility(self, client_id, tag_number, facility_id)-> Optional[dict]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) resolve client (1 / MASSTCS / masstcs) -> actual code stored in asset_mstr
                client_str = str(client_id)
                cur.execute(
                    """
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_name = %s
                    OR client_code = %s
                    OR CAST(client_id AS text) = %s
                    LIMIT 1
                    """,
                    (client_str, client_str, client_str),
                )
                row = cur.fetchone()
                if not row:
                    return None
                _, resolved_client_code = row  # e.g. 'masstcs'

                # 2) fetch the asset
                cur.execute(
                    """
                    SELECT tag_number, facility_id, description, type_desc,
                        manufacturer_desc, model_num, equ_model_name,
                        orig_manufacturer_desc, serial_num, equ_status_desc,
                        udi_code, guid
                    FROM asset_mstr
                    WHERE tag_number = %s
                    AND facility_id = %s
                    AND LOWER(BTRIM(client_id)) = LOWER(BTRIM(%s))
                    LIMIT 1
                    """,
                    (tag_number, facility_id, resolved_client_code),
                )
                row = cur.fetchone()
                if not row:
                    return None
                cols = [d[0] for d in cur.description]
                return dict(zip(cols, row))
        finally:
            self.db.put_connection(conn)

    # --- Dropdown sources for the UI ---
    
    async def get_asset_filters(self, client_id: int, facility_id: str | None = None) -> dict:
        """
        Return all distinct values for dropdowns, scoped to this client (by code)
        and optionally to one facility.
        """
        def _work():
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    # 1) get client_code for this client_id
                    cur.execute("""
                        SELECT client_code
                        FROM common.clients
                        WHERE client_id = %s
                        LIMIT 1
                    """, (client_id,))
                    row = cur.fetchone()
                    if not row:
                        return {
                            "facilities": [],
                            "types": [],
                            "tag_numbers": [],
                            "serial_numbers": [],
                            "model_numbers": [],
                            "manufacturers": [],
                            "statuses": [],
                        }
                    (client_code,) = row

                    filters: dict[str, list] = {}

                    # facilities (this one ignores facility_id on purpose so UI can show all)
                    cur.execute("""
                        SELECT DISTINCT facility_id
                        FROM asset_mstr
                        WHERE client_id = %s
                        ORDER BY facility_id
                    """, (client_code,))
                    filters["facilities"] = [r[0] for r in cur.fetchall()]

                    # we will reuse params for the rest
                    base_params = [client_code]
                    extra_sql = ""
                    if facility_id:
                        extra_sql = " AND facility_id = %s"
                        base_params = [client_code, facility_id]

                    # types
                    cur.execute(f"""
                        SELECT DISTINCT type_desc
                        FROM asset_mstr
                        WHERE client_id = %s {extra_sql}
                        ORDER BY type_desc
                    """, base_params)
                    filters["types"] = [r[0] for r in cur.fetchall()]

                    # tag numbers
                    cur.execute(f"""
                        SELECT DISTINCT tag_number
                        FROM asset_mstr
                        WHERE client_id = %s {extra_sql}
                        ORDER BY tag_number
                    """, base_params)
                    filters["tag_numbers"] = [r[0] for r in cur.fetchall()]

                    # serials
                    cur.execute(f"""
                        SELECT DISTINCT serial_num
                        FROM asset_mstr
                        WHERE client_id = %s {extra_sql}
                        ORDER BY serial_num
                    """, base_params)
                    filters["serial_numbers"] = [r[0] for r in cur.fetchall()]

                    # models
                    cur.execute(f"""
                        SELECT DISTINCT model_num
                        FROM asset_mstr
                        WHERE client_id = %s {extra_sql}
                        ORDER BY model_num
                    """, base_params)
                    filters["model_numbers"] = [r[0] for r in cur.fetchall()]

                    # manufacturers
                    cur.execute(f"""
                        SELECT DISTINCT manufacturer_desc
                        FROM asset_mstr
                        WHERE client_id = %s {extra_sql}
                        ORDER BY manufacturer_desc
                    """, base_params)
                    filters["manufacturers"] = [r[0] for r in cur.fetchall()]

                    # statuses
                    cur.execute(f"""
                        SELECT DISTINCT equ_status_desc
                        FROM asset_mstr
                        WHERE client_id = %s {extra_sql}
                        ORDER BY equ_status_desc
                    """, base_params)
                    filters["statuses"] = [r[0] for r in cur.fetchall()]

                    return filters
            finally:
                self.db.put_connection(conn)

        return await IOLoop.current().run_in_executor(None, _work)

    # --- Asset types endpoint ---
    async def get_asset_types(self, client_id: int) -> list[str]:
        def _work():
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    # 1) get client_code for this numeric client_id
                    cur.execute("""
                        SELECT client_code
                        FROM common.clients
                        WHERE client_id = %s
                        LIMIT 1
                    """, (client_id,))
                    row = cur.fetchone()
                    if not row:
                        return []
                    (client_code,) = row  # e.g. 'masstcs'

                    # 2) use that code against asset_mstr
                    cur.execute("""
                        SELECT DISTINCT type_desc
                        FROM asset_mstr
                        WHERE client_id = %s
                        AND type_desc IS NOT NULL
                        ORDER BY type_desc
                    """, (client_code,))
                    return [r[0] for r in cur.fetchall()]
            finally:
                self.db.put_connection(conn)

        return await IOLoop.current().run_in_executor(None, _work)

    async def add_asset_dynamic(self, data: Dict[str, Any]) -> dict:
        # must be a dict
        if not isinstance(data, dict):
            return {"success": False, "error": "Invalid payload"}

        # we expect a numeric client_id in the payload
        if "client_id" not in data or "facility_id" not in data:
            return {"success": False, "error": "client_id and facility_id are required"}
        if "tag_number" not in data:
            return {"success": False, "error": "tag_number is required"}

        # 1) get client_code for this numeric client_id
        client_id_val = data["client_id"]
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id_val,))
                row = cur.fetchone()
            # return conn before await
        finally:
            self.db.put_connection(conn)

        if not row:
            return {"success": False, "error": "Unknown client_id"}
        (client_code,) = row   # e.g. 'masstcs'

        # 2) filter allowed columns, but force client_id to be the code we just fetched
        filtered = {k: v for k, v in data.items() if k in self._ASSET_ALLOWED_COLUMNS}
        filtered["client_id"] = client_code  # <- normalize to code

        cols = list(filtered.keys())
        placeholders = [f"%({c})s" for c in cols]
        sql = f"""
            INSERT INTO asset_mstr ({', '.join(cols)})
            VALUES ({', '.join(placeholders)})
            RETURNING tag_number, client_id, facility_id;
        """
        try:
            row = await self.db.fetch_one(sql, filtered)
            return {"success": True, "key": row}
        except Exception as e:
            err = str(e)
            if "unique_serial_per_model" in err:
                return {"success": False, "error": "Serial number already exists for this model."}
            if "asset_mstr_unique_guid" in err:
                return {"success": False, "error": "GUID already exists."}
            if "asset_mstr_unique_udi" in err:
                return {"success": False, "error": "UDI code already exists."}
            if "asset_mstr_pkey" in err:
                return {"success": False, "error": "Asset with this Tag/Client/Facility already exists."}
            return {"success": False, "error": err}


    async def add_asset_strict(
        self,
        client_id,            # numeric, from session/user
        tag_number,
        description,
        type_desc,
        manufacturer_desc,
        model_num,
        equ_model_name,
        orig_manufacturer_desc,
        serial_num,
        equ_status_desc,
        facility_id,
        udi_code=None,
        guid=None,
    ) -> dict:
        # 1) look up client_code from numeric client_id
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
        finally:
            self.db.put_connection(conn)

        if not row:
            return {"success": False, "error": "Unknown client_id"}
        (client_code,) = row   # e.g. 'masstcs'

        # 2) normalize payload, but put the code as client_id
        p = self._normalize_payload(
            {
                "client_id": client_code,   # <- IMPORTANT: store code in asset_mstr
                "tag_number": tag_number,
                "facility_id": facility_id,
                "description": description,
                "type_desc": type_desc,
                "manufacturer_desc": manufacturer_desc,
                "model_num": model_num,
                "equ_model_name": equ_model_name,
                "orig_manufacturer_desc": orig_manufacturer_desc,
                "serial_num": serial_num,
                "equ_status_desc": equ_status_desc,
                "udi_code": udi_code,
                "guid": guid,
            }
        )

        # required fields checks
        for k, msg in [
            ("facility_id", "Facility is required."),
            ("tag_number", "Tag number is required."),
            ("serial_num", "Serial number is required."),
            ("udi_code", "UDI code is required."),
            ("guid", "GUID is required."),
        ]:
            if not p.get(k):
                return {"success": False, "error": msg}

        try:
            # 3) serial uniqueness (per client_code + model_num)
            if p["serial_num"] != "Not Available":
                row = await self.db.fetch_one(
                    """
                    SELECT 1 FROM asset_mstr
                    WHERE client_id = %(client_id)s
                    AND model_num  = %(model_num)s
                    AND serial_num = %(serial_num)s
                    LIMIT 1
                    """,
                    p,
                )
                if row:
                    return {"success": False, "error": "Serial number already exists for this model."}

            # 4) UDI uniqueness
            if p["udi_code"] != "Not Available":
                row = await self.db.fetch_one(
                    "SELECT 1 FROM asset_mstr WHERE client_id = %(client_id)s AND udi_code = %(udi_code)s LIMIT 1",
                    p,
                )
                if row:
                    return {"success": False, "error": "UDI code already exists."}

            # 5) GUID uniqueness
            if p["guid"] != "Not Available":
                row = await self.db.fetch_one(
                    "SELECT 1 FROM asset_mstr WHERE client_id = %(client_id)s AND guid = %(guid)s LIMIT 1",
                    p,
                )
                if row:
                    return {"success": False, "error": "GUID already exists."}

            # 6) same tag/client/facility
            row = await self.db.fetch_one(
                """
                SELECT 1 FROM asset_mstr
                WHERE tag_number = %(tag_number)s
                AND client_id = %(client_id)s
                AND facility_id = %(facility_id)s
                LIMIT 1
                """,
                p,
            )
            if row:
                return {"success": False, "error": "Asset with this Tag/Client/Facility already exists."}

            # 7) insert with the code
            sql = """
                INSERT INTO asset_mstr (
                    tag_number, description, type_desc, manufacturer_desc,
                    model_num, equ_model_name, orig_manufacturer_desc,
                    serial_num, equ_status_desc, facility_id, client_id,
                    udi_code, guid
                ) VALUES (
                    %(tag_number)s, %(description)s, %(type_desc)s, %(manufacturer_desc)s,
                    %(model_num)s, %(equ_model_name)s, %(orig_manufacturer_desc)s,
                    %(serial_num)s, %(equ_status_desc)s, %(facility_id)s, %(client_id)s,
                    %(udi_code)s, %(guid)s
                )
                RETURNING tag_number, client_id, facility_id;
            """
            row = await self.db.fetch_one(sql, p)
            return {"success": True, "key": row}
        except Exception as e:
            return {"success": False, "error": str(e)}


    # =========================
    #  PERMISSIONS (add/approve)
    # =========================
    async def user_can_add_asset(self, email: str, client_id: str, facility_id: str) -> bool:
        # normalize client_id -> get the row (we may not even need client_code here,
        # but we do it to keep the pattern consistent)
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                client_row = cur.fetchone()
        finally:
            self.db.put_connection(conn)

        # now do the real permission logic
        user_id, _, roles = await self._get_user_roles_by_email(email)
        if not user_id:
            return False

        # directors/admins in that client can add anywhere
        if any(r["role_name"] in ("director", "admin") for r in roles):
            return True

        # manager → check manager_facilities (this table still uses email + facility)
        if any(r["role_name"] == "manager" for r in roles):
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT can_asset_add
                        FROM manager_facilities
                        WHERE LOWER(email) = LOWER(%s)
                        AND facility_id = %s
                        LIMIT 1
                    """, (email, facility_id))
                    row = cur.fetchone()
                    return bool(row and row[0])
            finally:
                self.db.put_connection(conn)

        return False


    async def user_is_approver(self, email: str, client_id: str, facility_id: str) -> bool:
        """
        Directors/Admins: approver everywhere.
        Managers: approver if can_asset_approve = true for that facility.
        """
        # same normalization pattern
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                client_row = cur.fetchone()
        finally:
            self.db.put_connection(conn)

        user_id, _, roles = await self._get_user_roles_by_email(email)

        if not user_id:
            return False

        if any(r["role_name"].lower() in ("director", "admin") for r in roles):
            return True

        if any(r["role_name"].lower() == "manager" for r in roles):
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT can_asset_approve
                        FROM manager_facilities
                        WHERE LOWER(email) = LOWER(%s)
                        AND facility_id = %s
                        LIMIT 1
                    """, (email, facility_id))
                    row = cur.fetchone()
                    return bool(row and row[0])
            finally:
                self.db.put_connection(conn)

        return False


    async def count_facility_approvers(self, client_id: str, facility_id: str) -> int:
        """
        Count approvers for a facility:
        - directors/admins (in this numeric client)
        - managers in manager_facilities with can_asset_approve = true at this facility
        """
        # normalize in your preferred way
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # get BOTH numeric id (for common.users) and code (in case you ever need it)
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return 0
                real_client_id, _client_code = row  # we use real_client_id below

                # directors/admins
                cur.execute("""
                    SELECT COUNT(*)
                    FROM common.users u
                    JOIN asset.user_roles ur ON ur.user_id = u.user_id
                    JOIN asset.roles r       ON r.role_id = ur.role_id
                    WHERE u.client_id = %s
                    AND r.role_name IN ('director','admin')
                """, (real_client_id,))
                directors = cur.fetchone()[0] or 0

                # managers with can_asset_approve for this facility
                cur.execute("""
                    SELECT COUNT(*)
                    FROM manager_facilities mf
                    JOIN common.users u ON LOWER(u.email) = LOWER(mf.email)
                    WHERE u.client_id = %s
                    AND mf.facility_id = %s
                    AND mf.can_asset_approve = TRUE
                """, (real_client_id, facility_id))
                mgrs = cur.fetchone()[0] or 0

                return int(directors) + int(mgrs)
        finally:
            self.db.put_connection(conn)

    # =========================
    #  STAGING CRUD
    # =========================
    async def submit_asset_to_staging(
        self,
        client_id: str,
        facility_id: str,
        form_data: dict,
        submitted_by: str
    ) -> int:
        """
        Insert a row into asset_staging.
        We assume asset_staging.client_id stores the numeric client_id,
        so we just insert the numeric one we got.
        """
        conn = self.db.get_connection()
        try:
            # normalize client_id from common.clients (your preferred style)
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    raise ValueError("Unknown client_id")
                real_client_id, _ = row

                cur.execute("""
                    INSERT INTO legacy.asset_staging (client_id, facility_id, form_data, submitted_by)
                    VALUES (%s, %s, %s::jsonb, %s)
                    RETURNING staging_id
                """, (str(real_client_id), str(facility_id), json.dumps(form_data), submitted_by))
                staging_id = cur.fetchone()[0]

            conn.commit()
            return staging_id
        finally:
            self.db.put_connection(conn)


    async def list_pending_assets(self, client_id: str, email: str, page: int = 1, per_page: int = 20) -> List[dict]:
        print("LIST_PENDING_HIT", client_id, email)
        offset = (page - 1) * per_page
        conn = self.db.get_connection()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                print("LIST_PENDING_NORMALIZED_CLIENT", client_id)
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    real_client_id = str(client_id)
                else:
                    real_client_id = str(row["client_id"])  # ✅ correct way for RealDictCursor
                print("LIST_PENDING_REAL_CLIENT", real_client_id)


                # Manager approver facilities (if any)
                cur.execute("""
                    SELECT facility_id
                    FROM legacy.manager_facilities
                    WHERE LOWER(email) = LOWER(%s)
                    AND can_asset_approve = TRUE
                """, (email,))
                facs = [r["facility_id"] for r in cur.fetchall()]
                print("LIST_PENDING_FACS", facs)

                # Debug count from same connection
                cur.execute("""
                    SELECT COUNT(*)
                    FROM legacy.asset_staging
                    WHERE client_id = %s AND status='Pending'
                """, (real_client_id,))
                cnt = cur.fetchone()["count"]
                print("LIST_PENDING_COUNT_FOR_CLIENT", cnt)

                if facs:
                    cur.execute("""
                        SELECT *
                        FROM legacy.asset_staging
                        WHERE client_id = %s
                        AND status = 'Pending'
                        AND facility_id = ANY(%s)
                        ORDER BY submitted_at ASC
                        LIMIT %s OFFSET %s
                    """, (real_client_id, facs, per_page, offset))
                else:
                    cur.execute("""
                        SELECT *
                        FROM legacy.asset_staging
                        WHERE client_id = %s
                        AND status = 'Pending'
                        ORDER BY submitted_at ASC
                        LIMIT %s OFFSET %s
                    """, (real_client_id, per_page, offset))

                rows = cur.fetchall()
                print("LIST_PENDING_RETURNING", len(rows))
                return rows
        finally:
            self.db.put_connection(conn)




    async def deny_staged_asset(
        self,
        staging_id: int,
        reviewer_email: str,
        comment: str | None = None
    ) -> bool:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    UPDATE legacy.asset_staging
                    SET status = 'Denied',
                        reviewed_by = %s,
                        reviewed_at = NOW(),
                        review_comment = %s
                    WHERE staging_id = %s
                    AND status = 'Pending'
                    RETURNING staging_id
                """, (reviewer_email, comment, staging_id))
                row = cur.fetchone()
            conn.commit()
            return bool(row)
        finally:
            self.db.put_connection(conn)


    async def approve_staged_asset(
        self,
        staging_id: int,
        reviewer_email: str
    ) -> tuple[bool, Optional[str], Optional[str]]:
        """
        Promote a Pending staged row into asset_mstr using your existing add_asset(...).
        Returns (ok, tag_number, error_message)
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute("""
                    SELECT *
                    FROM legacy.asset_staging
                    WHERE staging_id = %s
                    AND status = 'Pending'
                    LIMIT 1
                """, (staging_id,))
                row = cur.fetchone()
                if not row:
                    return (False, None, "Not pending or not found")

                form        = row["form_data"] or {}
                # note: in staging we stored the numeric client_id already
                real_client_id = row["client_id"]
                facility_id    = row["facility_id"]

                # ---- Map staged form to your existing add_asset(...) call ----
                tag_number             = form.get("tag_number")
                description            = form.get("description")
                type_desc              = form.get("type_desc")
                manufacturer_desc      = form.get("manufacturer_desc")
                model_num              = form.get("model_num")
                equ_model_name         = form.get("equ_model_name")
                orig_manufacturer_desc = form.get("orig_manufacturer_desc")
                serial_num             = form.get("serial_num")
                equ_status_desc        = form.get("equ_status_desc")
                udi_code               = form.get("udi_code")
                guid                   = form.get("guid")

                # 1) Insert into asset_mstr (your add_asset will normalize further if it needs to)
                res = await self.add_asset(
                    client_id=real_client_id,
                    tag_number=tag_number,
                    description=description,
                    type_desc=type_desc,
                    manufacturer_desc=manufacturer_desc,
                    model_num=model_num,
                    equ_model_name=equ_model_name,
                    orig_manufacturer_desc=orig_manufacturer_desc,
                    serial_num=serial_num,
                    equ_status_desc=equ_status_desc,
                    facility_id=facility_id,
                    udi_code=udi_code,
                    guid=guid,
                )
                if not res.get("success"):
                    return (False, None, res.get("error") or "Insert failed")

                # 2) MOVE any staged files -> final asset_images
                await self.migrate_staging_files_to_asset(
                    staging_id=staging_id,
                    client_id=str(real_client_id),  # folder names are often strings
                    facility_id=facility_id,
                    tag_number=tag_number,
                )

                # 3) Mark the staging row as Approved
                cur.execute("""
                    UPDATE legacy.asset_staging
                    SET status = 'Approved',
                        reviewed_by = %s,
                        reviewed_at = NOW()
                    WHERE staging_id = %s
                """, (reviewer_email, staging_id))

            conn.commit()
            return (True, tag_number, None)
        finally:
            self.db.put_connection(conn)


    async def has_any_approver_scope(self, email: str, client_id: str) -> bool:
        """
        True if this user is director/admin in this client, OR
        is a manager with at least one facility where can_asset_approve = true.
        """
        # normalize client first (your pattern)
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return False
                real_client_id, _ = row
        finally:
            self.db.put_connection(conn)

        # now look at the roles
        user_id, _, roles = await self._get_user_roles_by_email(email)
        if not user_id:
            return False

        if any(r["role_name"] in ("director", "admin") for r in roles):
            return True

        if any(r["role_name"] == "manager" for r in roles):
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT 1
                        FROM legacy.manager_facilities
                        WHERE LOWER(email) = LOWER(%s)
                        AND can_asset_approve = TRUE
                        LIMIT 1
                    """, (email,))
                    return cur.fetchone() is not None
            finally:
                self.db.put_connection(conn)

        return False

    # Small helper for direct-add path (no staging) if no approvers exist and user confirms
    async def create_asset_from_form(
        self,
        form: dict,
        client_id: str,
        facility_id: str
    ) -> tuple[Optional[str], Optional[str]]:
        # normalize client first (your style)
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return None, "Unknown client_id"
                real_client_id, _ = row
        finally:
            self.db.put_connection(conn)

        tag_number             = form.get("tag_number")
        description            = form.get("description")
        type_desc              = form.get("type_desc")
        manufacturer_desc      = form.get("manufacturer_desc")
        model_num              = form.get("model_num")
        equ_model_name         = form.get("equ_model_name")
        orig_manufacturer_desc = form.get("orig_manufacturer_desc")
        serial_num             = form.get("serial_num")
        equ_status_desc        = form.get("equ_status_desc")
        udi_code               = form.get("udi_code")
        guid                   = form.get("guid")

        res = await self.add_asset(
            client_id=real_client_id,
            tag_number=tag_number,
            description=description,
            type_desc=type_desc,
            manufacturer_desc=manufacturer_desc,
            model_num=model_num,
            equ_model_name=equ_model_name,
            orig_manufacturer_desc=orig_manufacturer_desc,
            serial_num=serial_num,
            equ_status_desc=equ_status_desc,
            facility_id=facility_id,
            udi_code=udi_code,
            guid=guid,
        )
        if not res.get("success"):
            return None, res.get("error")
        return tag_number, None


    async def add_asset(
        self,
        client_id,
        tag_number,
        description,
        type_desc,
        manufacturer_desc,
        model_num,
        equ_model_name,
        orig_manufacturer_desc,
        serial_num,
        equ_status_desc,
        facility_id,
        udi_code=None,
        guid=None,
    ) -> dict:
        # keep it thin: just forward after we normalized client_id upstream
        return await self.add_asset_strict(
            client_id,
            tag_number,
            description,
            type_desc,
            manufacturer_desc,
            model_num,
            equ_model_name,
            orig_manufacturer_desc,
            serial_num,
            equ_status_desc,
            facility_id,
            udi_code,
            guid,
        )


    async def list_manufacturers(self, client_id, facility_id=None) -> list[str]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # get client_code
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                client_code = row[0] if row else None

                rows = []

                # 1) client + facility
                if client_code and facility_id:
                    cur.execute("""
                        SELECT DISTINCT manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE client_id = %s
                        AND facility_id = %s
                        AND manufacturer_desc IS NOT NULL
                        AND btrim(manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (client_code, facility_id))
                    rows = cur.fetchall()

                # 2) client only
                if not rows and client_code:
                    cur.execute("""
                        SELECT DISTINCT manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE client_id = %s
                        AND manufacturer_desc IS NOT NULL
                        AND btrim(manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (client_code,))
                    rows = cur.fetchall()

                # 3) no client, maybe facility
                if not rows and facility_id:
                    cur.execute("""
                        SELECT DISTINCT manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE facility_id = %s
                        AND manufacturer_desc IS NOT NULL
                        AND btrim(manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (facility_id,))
                    rows = cur.fetchall()

                # 4) give me *something*
                if not rows:
                    cur.execute("""
                        SELECT DISTINCT manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE manufacturer_desc IS NOT NULL
                        AND btrim(manufacturer_desc) <> ''
                        ORDER BY 1
                    """)
                    rows = cur.fetchall()

                return [r[0] for r in rows]
        finally:
            self.db.put_connection(conn)


    async def list_orig_manufacturers(self, client_id, facility_id, manufacturer_desc) -> list[str]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                client_code = row[0] if row else None

                rows = []

                # 1) client + facility
                if client_code and facility_id:
                    cur.execute("""
                        SELECT DISTINCT orig_manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE client_id = %s
                        AND facility_id = %s
                        AND manufacturer_desc = %s
                        AND orig_manufacturer_desc IS NOT NULL
                        AND btrim(orig_manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (client_code, facility_id, manufacturer_desc))
                    rows = cur.fetchall()

                # 2) client only
                if not rows and client_code:
                    cur.execute("""
                        SELECT DISTINCT orig_manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE client_id = %s
                        AND manufacturer_desc = %s
                        AND orig_manufacturer_desc IS NOT NULL
                        AND btrim(orig_manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (client_code, manufacturer_desc))
                    rows = cur.fetchall()

                # 3) facility only
                if not rows and facility_id:
                    cur.execute("""
                        SELECT DISTINCT orig_manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE facility_id = %s
                        AND manufacturer_desc = %s
                        AND orig_manufacturer_desc IS NOT NULL
                        AND btrim(orig_manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (facility_id, manufacturer_desc))
                    rows = cur.fetchall()

                # 4) any
                if not rows:
                    cur.execute("""
                        SELECT DISTINCT orig_manufacturer_desc
                        FROM legacy.asset_mstr
                        WHERE manufacturer_desc = %s
                        AND orig_manufacturer_desc IS NOT NULL
                        AND btrim(orig_manufacturer_desc) <> ''
                        ORDER BY 1
                    """, (manufacturer_desc,))
                    rows = cur.fetchall()

                return [r[0] for r in rows]
        finally:
            self.db.put_connection(conn)

    async def list_model_names(self, client_id, facility_id, manufacturer_desc, orig_manufacturer_desc) -> list[str]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # get client_code once
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                client_code = row[0] if row else None

                fac  = facility_id or None
                orig = (orig_manufacturer_desc or "").strip() or None

                rows = []

                # Try within this client first (facility filter is optional)
                if client_code:
                    cur.execute("""
                        SELECT DISTINCT equ_model_name
                        FROM legacy.asset_mstr
                        WHERE client_id = %s
                        AND (%s::text IS NULL OR facility_id = %s)
                        AND LOWER(BTRIM(manufacturer_desc)) = LOWER(BTRIM(%s))
                        AND (%s::text IS NULL OR LOWER(BTRIM(orig_manufacturer_desc)) = LOWER(BTRIM(%s)))
                        AND equ_model_name IS NOT NULL
                        AND BTRIM(equ_model_name) <> ''
                        ORDER BY 1
                    """, (client_code, fac, fac, manufacturer_desc, orig, orig))
                    rows = cur.fetchall()

                # Fallback: search globally (no client restriction) if nothing found
                if not rows:
                    cur.execute("""
                        SELECT DISTINCT equ_model_name
                        FROM legacy.asset_mstr
                        WHERE LOWER(BTRIM(manufacturer_desc)) = LOWER(BTRIM(%s))
                        AND (%s::text IS NULL OR LOWER(BTRIM(orig_manufacturer_desc)) = LOWER(BTRIM(%s)))
                        AND equ_model_name IS NOT NULL
                        AND BTRIM(equ_model_name) <> ''
                        ORDER BY 1
                    """, (manufacturer_desc, orig, orig))
                    rows = cur.fetchall()

                return [r[0] for r in rows]
        finally:
            self.db.put_connection(conn)


    async def list_model_numbers(
        self,
        client_id,
        facility_id,
        manufacturer_desc,
        orig_manufacturer_desc,
        equ_model_name
    ) -> list[str]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # get client_code once
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                client_code = row[0] if row else None

                fac   = facility_id or None
                orig  = (orig_manufacturer_desc or "").strip() or None
                model = (equ_model_name or "").strip() or None

                rows = []

                # Try within this client first (facility/model/orig filters are optional)
                if client_code:
                    cur.execute("""
                        SELECT DISTINCT model_num
                        FROM legacy.asset_mstr
                        WHERE client_id = %s
                        AND (%s::text IS NULL OR facility_id = %s)
                        AND LOWER(BTRIM(manufacturer_desc)) = LOWER(BTRIM(%s))
                        AND (%s::text IS NULL OR LOWER(BTRIM(orig_manufacturer_desc)) = LOWER(BTRIM(%s)))
                        AND (%s::text IS NULL OR LOWER(BTRIM(equ_model_name)) = LOWER(BTRIM(%s)))
                        AND model_num IS NOT NULL
                        AND BTRIM(model_num) <> ''
                        ORDER BY 1
                    """, (client_code, fac, fac, manufacturer_desc, orig, orig, model, model))
                    rows = cur.fetchall()

                # Fallback: search globally if nothing found
                if not rows:
                    cur.execute("""
                        SELECT DISTINCT model_num
                        FROM legacy.asset_mstr
                        WHERE LOWER(BTRIM(manufacturer_desc)) = LOWER(BTRIM(%s))
                        AND (%s::text IS NULL OR LOWER(BTRIM(orig_manufacturer_desc)) = LOWER(BTRIM(%s)))
                        AND (%s::text IS NULL OR LOWER(BTRIM(equ_model_name)) = LOWER(BTRIM(%s)))
                        AND model_num IS NOT NULL
                        AND BTRIM(model_num) <> ''
                        ORDER BY 1
                    """, (manufacturer_desc, orig, orig, model, model))
                    rows = cur.fetchall()

                return [r[0] for r in rows]
        finally:
            self.db.put_connection(conn)



    async def list_type_descs(self) -> List[str]:
        """
        This one doesn’t need client lookup — it’s a global view.
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT type_desc
                    FROM type_union
                    ORDER BY type_desc
                """)
                return [r[0] for r in cur.fetchall()]
        finally:
            self.db.put_connection(conn)


    async def list_device_subcategories(self, base_type_desc: str) -> List[str]:
        """
        Return subcategories that start with '<base_type_desc>, '.
        If none exist, return ['None'].
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT type_desc
                    FROM type_union
                    WHERE type_desc LIKE %s
                    AND type_desc <> %s
                    ORDER BY 1
                """, (base_type_desc + ", %", base_type_desc))
                rows = [r[0] for r in cur.fetchall()]
                return ["None"] if not rows else (["None"] + rows)
        finally:
            self.db.put_connection(conn)

    

    async def get_manufacturer_metadata(self, manufacturer_desc: str, *_ignore, **__ignore)-> dict:
        """
        Look up manufacturercode by manufacturer_desc.
        If missing or blank, generate a unique code, persist it, and return it.
        Only uses manufacturer_metadata(manufacturer_desc, manufacturercode).
        """
        if not manufacturer_desc:
            return {"manufacturercode": None}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) Existing code?
                cur.execute("""
                    SELECT manufacturercode
                    FROM manufacturer_metadata
                    WHERE manufacturer_desc = %s
                    LIMIT 1
                """, (manufacturer_desc,))
                row = cur.fetchone()
                if row and (row[0] or "").strip():
                    return {"manufacturercode": row[0]}

                # 2) Need to create a new unique code
                cur.execute("""
                    SELECT manufacturercode
                    FROM manufacturer_metadata
                    WHERE manufacturercode IS NOT NULL AND btrim(manufacturercode) <> ''
                """)
                existing = {r[0] for r in cur.fetchall()}

                new_code = self._make_mfr_code(manufacturer_desc, existing)

                # 3) Insert or fill blank via upsert
                cur.execute("""
                    INSERT INTO manufacturer_metadata (manufacturer_desc, manufacturercode)
                    VALUES (%s, %s)
                    ON CONFLICT (manufacturer_desc) DO UPDATE
                    SET manufacturercode = COALESCE(
                        NULLIF(manufacturer_metadata.manufacturercode, ''),
                        EXCLUDED.manufacturercode
                    )
                    RETURNING manufacturercode
                """, (manufacturer_desc, new_code))
                code = cur.fetchone()[0]
                conn.commit()
                return {"manufacturercode": code}
        finally:
            self.db.put_connection(conn)

    async def guess_by_serial(
        self,
        client_id: str,
        serial_num: str,
        facility_id: str = None,
        limit: int = 5
    ) -> dict:
        """
        Serial-only → probable manufacturer/model from asset_mstr.
        1) Exact match (same client [+ facility]) → return that row (confidence 1.0).
        2) Else use pg_trgm similarity to find close serials and rank them.
        Returns: {"exact": {...} or None, "candidates": [ ... ]}
        client_id (numeric) -> common.clients -> client_code
        then use client_code on asset_mstr.
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # resolve client_id -> client_code
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"exact": None, "candidates": []}
                (client_code,) = row

                # 1) exact match
                if facility_id:
                    cur.execute("""
                        SELECT manufacturer_desc, orig_manufacturer_desc, equ_model_name,
                            model_num, type_desc, serial_num
                        FROM asset_mstr
                        WHERE client_id = %s AND facility_id = %s AND serial_num = %s
                        LIMIT 1
                    """, (client_code, facility_id, serial_num))
                else:
                    cur.execute("""
                        SELECT manufacturer_desc, orig_manufacturer_desc, equ_model_name,
                            model_num, type_desc, serial_num
                        FROM asset_mstr
                        WHERE client_id = %s AND serial_num = %s
                        LIMIT 1
                    """, (client_code, serial_num))
                exact = cur.fetchone()
                if exact:
                    return {
                        "exact": {
                            "manufacturer_desc":     exact[0],
                            "orig_manufacturer_desc": exact[1],
                            "equ_model_name":        exact[2],
                            "model_num":             exact[3],
                            "type_desc":             exact[4],
                            "serial_num":            exact[5],
                            "confidence":            1.0,
                        },
                        "candidates": []
                    }

                # 2) similarity candidates
                if facility_id:
                    cur.execute("""
                        SELECT manufacturer_desc, orig_manufacturer_desc, equ_model_name,
                            model_num, type_desc, serial_num,
                            GREATEST(
                                similarity(serial_num, %s),
                                CASE WHEN LEFT(serial_num,3)=LEFT(%s,3) THEN 0.2 ELSE 0 END +
                                CASE WHEN RIGHT(serial_num,3)=RIGHT(%s,3) THEN 0.2 ELSE 0 END
                            ) AS score
                        FROM asset_mstr
                        WHERE client_id = %s
                        AND facility_id = %s
                        AND serial_num IS NOT NULL
                        ORDER BY score DESC
                        LIMIT %s
                    """, (serial_num, serial_num, serial_num, client_code, facility_id, limit))
                else:
                    cur.execute("""
                        SELECT manufacturer_desc, orig_manufacturer_desc, equ_model_name,
                            model_num, type_desc, serial_num,
                            GREATEST(
                                similarity(serial_num, %s),
                                CASE WHEN LEFT(serial_num,3)=LEFT(%s,3) THEN 0.2 ELSE 0 END +
                                CASE WHEN RIGHT(serial_num,3)=RIGHT(%s,3) THEN 0.2 ELSE 0 END
                            ) AS score
                        FROM asset_mstr
                        WHERE client_id = %s
                        AND serial_num IS NOT NULL
                        ORDER BY score DESC
                        LIMIT %s
                    """, (serial_num, serial_num, serial_num, client_code, limit))

                rows = cur.fetchall() or []

                best = {}
                for r in rows:
                    key = (r[0], r[1], r[2], r[3], r[4])
                    score = float(r[6] or 0.0)
                    if key not in best or score > best[key]["confidence"]:
                        best[key] = {
                            "manufacturer_desc":     r[0],
                            "orig_manufacturer_desc": r[1],
                            "equ_model_name":        r[2],
                            "model_num":             r[3],
                            "type_desc":             r[4],
                            "sample_serial":         r[5],
                            "confidence":            score,
                        }

                candidates = sorted(best.values(), key=lambda x: x["confidence"], reverse=True)
                return {"exact": None, "candidates": candidates}
        finally:
            self.db.put_connection(conn)


            
    def _make_mfr_code(self, name: str, existing_codes: set) -> str:
        """
        Deterministic, human-ish code from manufacturer name.
        Ensures uniqueness vs existing_codes by suffixing a short hash if needed.
        Examples:
          "3M Health Care (ECRI)" -> "3MHC"
          "Philips Healthcare (ECRI)" -> "PHILIPS"
        """
        if not name:
            return None

        base = name.strip()
        # keep letters/numbers only to shape a stable "slug"
        import re, hashlib
        words = re.findall(r"[A-Za-z0-9]+", base)
        if not words:
            return None

        # prefer long first word, else take initials
        if len(words[0]) >= 6:
            code = words[0][:8].upper()
        else:
            # build initials up to ~8 chars
            initials = "".join(w[0] for w in words if w)
            code = initials[:8].upper()

        # Avoid collisions
        candidate = code
        i = 1
        while candidate in existing_codes:
            # short stable hash from full name
            h = hashlib.blake2b(base.encode("utf-8"), digest_size=2).hexdigest().upper()
            # try CODE+hash or CODE+num
            candidate = (code + h)[:10] if i == 1 else (f"{code}{i}")[:10]
            i += 1

        return candidate
    
    # === TYPE CODE LOOKUP =========================================================
    async def get_device_code_for_type(self, type_desc: str)-> Optional[int]:
        """
        Return device_code from type_catalog for a given type_desc.
        Match is case/space-insensitive. Returns None if not found.
        """
        if not type_desc:
            return None
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT device_code
                    FROM legacy.type_catalog
                    WHERE LOWER(BTRIM(type_desc)) = LOWER(BTRIM(%s))
                    """,
                    (type_desc,)
                )
                row = cur.fetchone()
                return row[0] if row is not None else None
        finally:
            self.db.put_connection(conn)

    async def upsert_type_codes(self, pairs) -> int:
        """
        Optional helper to bulk insert/update (type_desc, device_code) pairs.
        pairs: list of (type_desc: str, device_code: int)
        """
        if not pairs:
            return 0
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                sql = """
                    INSERT INTO legacy.type_catalog (type_desc, device_code)
                    VALUES %s
                    ON CONFLICT (type_desc)
                    DO UPDATE SET device_code = EXCLUDED.device_code
                """
                vals = [((t or "").strip(), int(c)) for (t, c) in pairs]
                execute_values(cur, sql, vals)
            conn.commit()
            return len(pairs)
        finally:
            self.db.put_connection(conn)


        

    async def lookup_by_model_num(self, model_num, equ_model_name=None)-> List[dict]:
        """
        Bottom→Top: may return multiple matches; frontend will ask user to choose.
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                if equ_model_name:
                    cur.execute("""
                        SELECT manufacturer_desc, orig_manufacturer_desc, equ_model_name,
                               model_num, type_desc, devicesubcategorycode
                        FROM mfr_catalog
                        WHERE model_num = %s AND equ_model_name = %s
                        ORDER BY manufacturer_desc, orig_manufacturer_desc
                    """, (model_num, equ_model_name))
                else:
                    cur.execute("""
                        SELECT manufacturer_desc, orig_manufacturer_desc, equ_model_name,
                               model_num, type_desc, devicesubcategorycode
                        FROM mfr_catalog
                        WHERE model_num = %s
                        ORDER BY equ_model_name, manufacturer_desc, orig_manufacturer_desc
                    """, (model_num,))
                rows = cur.fetchall()
                return [
                    {
                        "manufacturer_desc": r[0],
                        "orig_manufacturer_desc": r[1],
                        "equ_model_name": r[2],
                        "model_num": r[3],
                        "type_desc": r[4],
                        "devicesubcategorycode": r[5],
                    }
                    for r in rows
                ]
        finally:
            self.db.put_connection(conn)

    async def check_serial_unique_by_model(
        self,
        client_id,
        serial_num,
        model_num,
        facility_id=None
    ) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                if not serial_num or serial_num == "Not Available" or not model_num:
                    return {"exists": False}

                # normalize client
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"exists": False}
                (client_code,) = row

                sql = """
                    SELECT tag_number, facility_id
                    FROM asset_mstr
                    WHERE client_id = %s
                    AND model_num  = %s
                    AND serial_num = %s
                    LIMIT 1
                """
                params = [client_code, model_num, serial_num]

                cur.execute(sql, params)
                row = cur.fetchone()
                if row:
                    return {"exists": True, "tag_number": row[0], "facility_id": row[1]}
                return {"exists": False}
        finally:
            self.db.put_connection(conn)

    async def check_guid_unique(self, guid, facility_id=None) -> dict: 
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                if facility_id:
                    cur.execute("""
                        SELECT tag_number, facility_id
                        FROM asset_mstr
                        WHERE guid = %s AND facility_id = %s
                        """, (guid, facility_id))
                else:
                    cur.execute("""
                        SELECT tag_number, facility_id
                        FROM asset_mstr
                        WHERE guid = %s
                        """, (guid,))
                row = cur.fetchone()
                if row:
                    return {"exists": True, "tag_number": row[0], "facility_id": row[1]}
                return {"exists": False}
        finally:
            self.db.put_connection(conn)

    async def check_udi_unique(self, udi_code, facility_id=None) -> dict: 
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                if facility_id:
                    cur.execute("""
                        SELECT tag_number, facility_id
                        FROM asset_mstr
                        WHERE udi_code = %s AND facility_id = %s
                        """, (udi_code, facility_id))
                else:
                    cur.execute("""
                        SELECT tag_number, facility_id
                        FROM asset_mstr
                        WHERE udi_code = %s
                        """, (udi_code,))
                row = cur.fetchone()
                if row:
                    return {"exists": True, "tag_number": row[0], "facility_id": row[1]}
                return {"exists": False}
        finally:
            self.db.put_connection(conn)



    async def update_asset(
        self,
        client_id,
        tag_number,
        facility_id,
        description=None,
        type_desc=None,
        manufacturer_desc=None,
        model_num=None,
        equ_model_name=None,
        orig_manufacturer_desc=None,
        serial_num=None,
        equ_status_desc=None,
        udi_code=None,
        guid=None
    ) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # normalize client
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown client"}
                (client_code,) = row

                updates = []
                values = []

                if description is not None:
                    updates.append("description = %s")
                    values.append(description)
                if type_desc is not None:
                    updates.append("type_desc = %s")
                    values.append(type_desc)
                if manufacturer_desc is not None:
                    updates.append("manufacturer_desc = %s")
                    values.append(manufacturer_desc)
                if model_num is not None:
                    updates.append("model_num = %s")
                    values.append(model_num)
                if equ_model_name is not None:
                    updates.append("equ_model_name = %s")
                    values.append(equ_model_name)
                if orig_manufacturer_desc is not None:
                    updates.append("orig_manufacturer_desc = %s")
                    values.append(orig_manufacturer_desc)

                # get current model_num
                cur.execute("""
                    SELECT model_num
                    FROM asset_mstr
                    WHERE tag_number = %s AND facility_id = %s AND client_id = %s
                """, (tag_number, facility_id, client_code))
                row_current = cur.fetchone()
                if not row_current:
                    return {"success": False, "error": "Asset not found"}
                current_model_num = row_current[0]
                target_model_num = model_num if model_num is not None else current_model_num

                if serial_num is not None:
                    if serial_num.strip() == "":
                        return {"success": False, "error": "Serial number is required"}
                    if serial_num != "Not Available":
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE client_id = %s
                            AND model_num  = %s
                            AND serial_num = %s
                            AND serial_num <> 'Not Available'
                            AND NOT (tag_number = %s AND facility_id = %s AND client_id = %s)
                            LIMIT 1
                        """, (client_code, target_model_num, serial_num,
                            tag_number, facility_id, client_code))
                        if cur.fetchone():
                            return {"success": False, "error": "Serial number already exists for this model."}
                    updates.append("serial_num = %s")
                    values.append(serial_num)

                if equ_status_desc is not None:
                    updates.append("equ_status_desc = %s")
                    values.append(equ_status_desc)

                if udi_code is not None:
                    if udi_code.strip() == "":
                        return {"success": False, "error": "UDI code is required"}
                    if udi_code != "Not Available":
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE udi_code = %s AND udi_code != 'Not Available'
                            AND NOT (tag_number = %s AND facility_id = %s AND client_id = %s)
                        """, (udi_code, tag_number, facility_id, client_code))
                        if cur.fetchone():
                            return {"success": False, "error": "UDI code already exists"}
                    updates.append("udi_code = %s")
                    values.append(udi_code)

                if guid is not None:
                    if guid.strip() == "":
                        return {"success": False, "error": "GUID is required"}
                    if guid != "Not Available":
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE guid = %s AND guid != 'Not Available'
                            AND NOT (tag_number = %s AND facility_id = %s AND client_id = %s)
                        """, (guid, tag_number, facility_id, client_code))
                        if cur.fetchone():
                            return {"success": False, "error": "GUID already exists"}
                    updates.append("guid = %s")
                    values.append(guid)

                if not updates:
                    return {"success": False, "error": "No fields to update"}

                set_clause = ", ".join(updates)
                query = f"""
                    UPDATE asset_mstr
                    SET {set_clause}
                    WHERE tag_number = %s AND facility_id = %s AND client_id = %s
                    RETURNING tag_number
                """
                values.extend([tag_number, facility_id, client_code])

                cur.execute(query, values)
                if cur.fetchone():
                    conn.commit()
                    return {"success": True}
                return {"success": False, "error": "Asset not found"}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)

   

    async def update_asset_full(self, client_id, facility_id, tag_number, payload: dict, updated_by: str) -> dict:
        # normalize client_id -> client_code
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown client"}
                (client_code,) = row
        finally:
            self.db.put_connection(conn)

        # rest is same, but use client_code below
        ALLOWED = {
            "description","type_desc","manufacturer_desc","model_num","equ_model_name",
            "orig_manufacturer_desc","serial_num","equ_status_desc","udi_code","guid",
            "manufacturercode","originalinstalldate","devicesubcategorycode","typecode",
            "accountcode","datepurchased","datereceived","dateaccepted","originalcost",
            "replacementcost","idnumber","itemidentifier","areacode","servicemanual",
            "networkenabled","networktype","networkportnumber","softwareversion",
            "metertypecode","meterreading","physicalconditioncode","owner","supportstatuscode",
            "dateretired","warrantycompanycode","warrantystartdate","warrantyenddate",
            "originalponumber","po_issuedate","deptname","room_id","level_id","buildingcode",
            "extendeddescription","options","softwaretest","costbasis","salvagevalue",
            "lifeexpectancy","startingdate","firstmonth","risknumber",
            "pm_schedule","assetimageurl","oem_asseturl","asset_tagimageurl",
            "udf_1","udf_2","udf_3","udf_4","udf_5","udf_6","udf_7","udf_8","udf_9","udf_10",
            "modelname","clientcode","manual_location"
        }

        def _norm(v):
            return v.strip() if isinstance(v, str) else v

        updates = {
            k: _norm(v)
            for k, v in (payload or {}).items()
            if k in ALLOWED and v is not None
        }

        if not updates:
            return {"success": False, "error": "No updatable fields provided."}

        for req in ("serial_num", "udi_code", "guid"):
            if req in updates and updates[req] == "":
                return {"success": False, "error": f"{req.replace('_',' ').title()} is required"}

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # serial uniqueness check
                if ("serial_num" in updates) or ("model_num" in updates):
                    if "model_num" in updates:
                        effective_model = updates["model_num"]
                    else:
                        cur.execute("""
                            SELECT model_num
                            FROM asset_mstr
                            WHERE client_id=%s AND facility_id=%s AND tag_number=%s
                        """, (client_code, facility_id, tag_number))
                        r = cur.fetchone()
                        effective_model = r[0] if r else None

                    serial = updates.get("serial_num", None)
                    if serial and serial != "Not Available":
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE client_id=%s
                            AND model_num = %s
                            AND serial_num = %s
                            AND NOT (tag_number=%s AND facility_id=%s)
                            AND serial_num <> 'Not Available'
                            LIMIT 1
                        """, (client_code, effective_model, serial, tag_number, facility_id))
                        if cur.fetchone():
                            return {"success": False, "error": "Serial number already exists for this model."}

                if "udi_code" in updates:
                    udi = updates["udi_code"]
                    if udi and udi != "Not Available":
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE udi_code=%s
                            AND udi_code <> 'Not Available'
                            AND NOT (tag_number=%s AND facility_id=%s AND client_id=%s)
                            LIMIT 1
                        """, (udi, tag_number, facility_id, client_code))
                        if cur.fetchone():
                            return {"success": False, "error": "UDI code already exists."}

                if "guid" in updates:
                    guid = updates["guid"]
                    if guid and guid != "Not Available":
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE guid=%s
                            AND guid <> 'Not Available'
                            AND NOT (tag_number=%s AND facility_id=%s AND client_id=%s)
                            LIMIT 1
                        """, (guid, tag_number, facility_id, client_code))
                        if cur.fetchone():
                            return {"success": False, "error": "GUID already exists."}

                for f in ("datecreated","dateupdated","createtimestamp","updatetimestamp","createdby","updatedby"):
                    updates.pop(f, None)

                updates["updatedby"] = updated_by
                updates["updatetimestamp"] = dt.datetime.now()

                set_frags = []
                params = []
                for k, v in updates.items():
                    set_frags.append(f"{k} = %s")
                    params.append(v)

                params.extend([client_code, facility_id, tag_number])

                sql = f"""
                    UPDATE asset_mstr
                    SET {", ".join(set_frags)}
                    WHERE client_id = %s AND facility_id = %s AND tag_number = %s
                    RETURNING tag_number
                """
                cur.execute(sql, params)
                if cur.fetchone():
                    conn.commit()
                    return {"success": True}
                else:
                    conn.rollback()
                    return {"success": False, "error": "Asset not found"}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)


    async def delete_asset(self, client_id, tag_number, facility_id) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # normalize
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown client"}
                (client_code,) = row

                cur.execute("""
                    UPDATE asset_mstr
                    SET is_archived = TRUE
                    WHERE tag_number = %s AND facility_id = %s AND client_id = %s
                    RETURNING tag_number
                """, (tag_number, facility_id, client_code))
                if cur.fetchone():
                    conn.commit()
                    return {"success": True, "message": "Asset archived successfully"}
                return {"success": False, "error": "Asset not found"}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)
    
    async def get_image_count(self, tag_number: str, facility_id: str, client_id: str) -> int:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # normalize
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
                if not row:
                    return 0
                (client_code,) = row

                cur.execute("""
                    SELECT COUNT(*)
                    FROM asset_images
                    WHERE tag_number = %s AND facility_id = %s AND client_id = %s
                """, (tag_number, facility_id, client_code))
                return int(cur.fetchone()[0] or 0)
        except Exception as e:
            print("[DB ERROR]", str(e))
            return 0
        finally:
            self.db.put_connection(conn)

    async def upload_image_to_disk(
        self,
        tag_number: str,
        facility_id: str,
        client_id: str,
        fileinfo: dict,
        description: str = "",
        content_type: str | None = None,
        rotation: int = 0,
    ) -> dict:
        """
        Save an uploaded image to disk (under /static/uploads/<client_code>/<facility>/<tag>/imgN.ext)
        and insert a row into asset_images, but ALWAYS using the client_code stored in DB.
        """
        try:
            # ---------- 0) Basic validations ----------
            if not fileinfo or "body" not in fileinfo or "filename" not in fileinfo:
                raise ValueError("Invalid file payload: 'body' and 'filename' are required.")

            body: bytes = fileinfo["body"] or b""
            original_filename: str = fileinfo["filename"] or "upload.bin"
            size_bytes: int = len(body)

            # Infer content type if none provided
            if not content_type:
                guessed, _ = mimetypes.guess_type(original_filename)
                content_type = guessed or "application/octet-stream"

            # Size guard (10MB)
            if size_bytes > MAX_IMAGE_BYTES:
                raise ValueError(f"Image exceeds 10MB limit ({size_bytes} bytes).")

            # ---------- 1) Resolve client to client_code ----------
            # caller may pass 1 / "1" / "masstcs" — we want the code used in asset_mstr/asset_images
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT client_code
                        FROM common.clients
                        WHERE CAST(client_id AS text) = %s
                        OR LOWER(client_code) = LOWER(%s)
                        OR LOWER(client_name) = LOWER(%s)
                        LIMIT 1
                    """, (str(client_id), str(client_id), str(client_id)))
                    row = cur.fetchone()
            finally:
                self.db.put_connection(conn)

            if not row:
                raise ValueError("Unknown client")
            (client_code,) = row

            # ---------- 2) Compute content hash ----------
            content_hash = hashlib.sha256(body).hexdigest()

            # ---------- 3) Optional fast duplicate check ----------
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT 1
                        FROM asset_images
                        WHERE client_id=%s AND facility_id=%s AND tag_number=%s AND content_hash=%s
                        LIMIT 1
                        """,
                        (client_code, facility_id, tag_number, content_hash),
                    )
                    if cur.fetchone():
                        raise ValueError("This exact image already exists for the asset (duplicate content).")
            finally:
                self.db.put_connection(conn)

            # ---------- 4) Build target folder & filename ----------
            # NOTE: we now use client_code here
            target_folder = os.path.join(BASE_UPLOAD_PATH, client_code, facility_id, tag_number)
            os.makedirs(target_folder, exist_ok=True)
            print("[UPLOAD] Target folder:", target_folder)

            ext = os.path.splitext(original_filename)[1].lower() or ".bin"

            existing = [
                f for f in os.listdir(target_folder)
                if f.startswith("img") and f[3:].split(".")[0].isdigit()
            ]
            next_img_num = (max([int(f[3:].split(".")[0]) for f in existing] + [0]) + 1) if existing else 1
            server_filename = f"img{next_img_num}{ext}"
            file_path = os.path.join(target_folder, server_filename)

            while os.path.exists(file_path):
                next_img_num += 1
                server_filename = f"img{next_img_num}{ext}"
                file_path = os.path.join(target_folder, server_filename)

            # ---------- 5) Write file to disk ----------
            print("[UPLOAD] Writing file:", file_path)
            with open(file_path, "wb") as f:
                f.write(body)

            # relative path → we also use client_code here
            image_path = f"uploads/{client_code}/{facility_id}/{tag_number}/{server_filename}"
            print("[UPLOAD] Image path saved to DB:", image_path)

            # ---------- 6) Insert DB record ----------
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO asset_images (
                            tag_number, facility_id, client_id, uploaded_at,
                            description, content_type, image_path, filename,
                            rotation, content_hash, image_size_bytes
                        )
                        VALUES (%s, %s, %s, CURRENT_TIMESTAMP,
                                %s, %s, %s, %s,
                                %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            tag_number, facility_id, client_code,
                            description, content_type, image_path, original_filename,
                            int(rotation) or 0, content_hash, size_bytes,
                        ),
                    )
                    new_id = cur.fetchone()[0]
                    conn.commit()
                    print("[UPLOAD] Inserted image record into DB, id:", new_id)
            except Exception:
                conn.rollback()
                # remove the file so we don't leave orphans
                try:
                    if os.path.exists(file_path):
                        os.remove(file_path)
                        print("[UPLOAD] Rolled back disk file due to DB error.")
                except Exception as rm_err:
                    print("[UPLOAD] Failed to remove file after DB error:", rm_err)
                raise
            finally:
                self.db.put_connection(conn)

            return {
                "success": True,
                "id": new_id,
                "image_path": image_path,
                "filename_saved": server_filename,
                "filename_original": original_filename,
                "size_bytes": size_bytes,
                "content_hash": content_hash,
                "content_type": content_type,
            }

        except Exception as e:
            print("[UPLOAD ERROR]", str(e))
            raise

        
    async def save_staging_file(self, client_id: str, staging_id: int, fileinfo, description="", rotation=0, content_type=None) -> int:
        os.makedirs(os.path.join(STAGING_UPLOAD_PATH, client_id, str(staging_id)), exist_ok=True)

        target_dir = os.path.join(STAGING_UPLOAD_PATH, client_id, str(staging_id))
        ext = os.path.splitext(fileinfo['filename'])[1].lower() or ".bin"
        existing = [f for f in os.listdir(target_dir) if f.startswith("file") and f[4:].split('.')[0].isdigit()]
        next_num = max([int(f[4:].split('.')[0]) for f in existing] + [0]) + 1
        fname = f"file{next_num}{ext}"
        full_path = os.path.join(target_dir, fname)

        body = fileinfo["body"]
        with open(full_path, "wb") as f:
            f.write(body)

        rel_path = f"uploads_staging/{client_id}/{staging_id}/{fname}"

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO asset_staging_files (staging_id, client_id, path, description, rotation, content_type, filename)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING id
                """, (staging_id, client_id, rel_path, description, rotation, content_type or fileinfo.get("content_type"), fileinfo['filename']))
                _id = cur.fetchone()[0]
            conn.commit()
            return _id
        finally:
            self.db.put_connection(conn)
    
    async def list_staging_files(self, staging_id: int) -> List[dict]:
        """
        Return [{id, url, path, filename, description, content_type, rotation}] for a staging row.
        'url' is a browser-usable /static/... URL that points to the saved file.
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT id, client_id, path, filename, description, rotation, content_type
                    FROM asset_staging_files
                    WHERE staging_id = %s
                    ORDER BY id
                """, (staging_id,))
                rows = cur.fetchall() or []

            files = []
            for (fid, client_id, rel_path, filename, desc, rotation, ctype) in rows:
                rel_path = rel_path or ""                # "uploads_staging/<client>/<staging>/<file>"
                url = "/static/" + rel_path.lstrip("/")  # browser URL
                files.append({
                    "id": fid,
                    "url": url,
                    "path": rel_path,
                    "filename": filename or "",
                    "description": desc or "",
                    "rotation": rotation or 0,
                    "content_type": ctype or mimetypes.guess_type(filename or "")[0] or "application/octet-stream",
                })
            return files
        finally:
            self.db.put_connection(conn)

    async def migrate_staging_files_to_asset(self, staging_id: int, client_id: str, facility_id: str, tag_number: str) -> None:
        # normalize client_id to code
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE CAST(client_id AS text) = %s
                    OR LOWER(client_code) = LOWER(%s)
                    OR LOWER(client_name) = LOWER(%s)
                    LIMIT 1
                """, (str(client_id), str(client_id), str(client_id)))
                row = cur.fetchone()
                if not row:
                    return
                (client_code,) = row
        finally:
            self.db.put_connection(conn)

        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT id, path, description, rotation, content_type, filename
                    FROM asset_staging_files
                    WHERE staging_id = %s
                    ORDER BY id
                """, (staging_id,))
                rows = cur.fetchall() or []

            target_folder = os.path.join(BASE_UPLOAD_PATH, client_code, facility_id, tag_number)
            os.makedirs(target_folder, exist_ok=True)
            existing = [f for f in os.listdir(target_folder) if f.startswith("img") and f[3:].split('.')[0].isdigit()]
            next_img_num = max([int(f[3:].split('.')[0]) for f in existing] + [0])

            for (_id, rel_path, description, rotation, content_type, orig_name) in rows:
                src_full = os.path.join(STATIC_ROOT, rel_path)
                try:
                    with open(src_full, "rb") as sf:
                        body = sf.read()
                except FileNotFoundError:
                    continue

                ext = os.path.splitext(orig_name or "")[1].lower() or os.path.splitext(src_full)[1].lower() or ".bin"
                next_img_num += 1
                final_name = f"img{next_img_num}{ext}"
                dst_full = os.path.join(target_folder, final_name)

                try:
                    os.replace(src_full, dst_full)
                except Exception:
                    import shutil
                    shutil.copy2(src_full, dst_full)
                    try:
                        os.remove(src_full)
                    except Exception:
                        pass

                final_rel = f"uploads/{client_code}/{facility_id}/{tag_number}/{final_name}"
                content_hash = _sha256_hex(body)

                with conn.cursor() as cur2:
                    cur2.execute("""
                        INSERT INTO asset_images (
                            tag_number, facility_id, client_id, image_path,
                            description, content_type, filename, rotation, content_hash
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, COALESCE(%s,0), %s)
                    """, (
                        tag_number, facility_id, client_code, final_rel,
                        description or "", content_type or "application/octet-stream",
                        orig_name or final_name, rotation or 0, content_hash
                    ))
            with conn.cursor() as cur:
                cur.execute("DELETE FROM asset_staging_files WHERE staging_id = %s", (staging_id,))
            conn.commit()
        finally:
            self.db.put_connection(conn)

    def get_images_for_asset(self, tag_number, facility_id, client_id) -> List[dict]:
        # normalize client_id → client_code
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE CAST(client_id AS text) = %s
                    OR LOWER(client_code) = LOWER(%s)
                    OR LOWER(client_name) = LOWER(%s)
                    LIMIT 1
                """, (str(client_id), str(client_id), str(client_id)))
                row = cur.fetchone()
                if not row:
                    return []
                (client_code,) = row

                cur.execute("""
                    SELECT id, description, content_type, filename, rotation
                    FROM asset_images
                    WHERE tag_number = %s AND facility_id = %s AND client_id = %s
                """, (tag_number, facility_id, client_code))

                results = cur.fetchall()
                images = []
                for image_id, description, content_type, filename, rotation in results:
                    images.append({
                        "id": image_id,
                        "url": f"/api/assets/images/{image_id}/stream",
                        "description": description or "",
                        "content_type": content_type or "application/octet-stream",
                        "filename": filename or "",
                        "rotation": rotation or 0
                    })
                return images
        except Exception as e:
            print("[DB ERROR]", str(e))
            return []
        finally:
            self.db.put_connection(conn)

    async def get_asset_image_meta(self, image_id: int) -> Optional[dict]:
        """
        Return {client_id, content_type, file_path, image_path, filename, rotation}
        for asset_images.id
        """
        sql = """
            SELECT id,
                client_id,
                content_type,
                image_path,
                filename,
                rotation
            FROM asset_images
            WHERE id = %(id)s
            LIMIT 1
        """
        row = await self.db.fetch_one(sql, {"id": image_id})
        if not row:
            return None

        # stored like "uploads/masstcs/MPEAST/TAG/img1.png"
        rel = (row["image_path"] or "").lstrip("/")     # guard against leading "/"
        full = os.path.join(STATIC_ROOT, rel)           # static/uploads/...

        return {
            "id": row["id"],
            # this will be the client_code (masstcs/umms) because that's what we store in asset_images
            "client_id": row["client_id"],
            "content_type": row.get("content_type") or "application/octet-stream",
            "image_path": rel,
            "file_path": full,
            "filename": row.get("filename"),
            "rotation": row.get("rotation") or 0,
        }

    async def get_staging_file_meta(self, file_id: int) -> Optional[dict]:
        """
        Return {client_id, content_type, file_path, path, filename, rotation}
        for asset_staging_files.id
        """
        sql = """
            SELECT id,
                client_id,
                path,
                content_type,
                filename,
                rotation
            FROM asset_staging_files
            WHERE id = %(id)s
            LIMIT 1
        """
        row = await self.db.fetch_one(sql, {"id": file_id})
        if not row:
            return None

        rel = (row["path"] or "").lstrip("/")      # e.g. uploads_staging/masstcs/12/file1.png
        full = os.path.join(STATIC_ROOT, rel)

        return {
            "id": row["id"],
            # this will already be the string you saved (your client code)
            "client_id": row["client_id"],
            "content_type": row.get("content_type") or "application/octet-stream",
            "path": rel,
            "file_path": full,
            "filename": row.get("filename"),
            "rotation": row.get("rotation") or 0,
        }

    async def delete_asset_image(self, file_id, client_id) -> bool:
        # normalize client_id
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE CAST(client_id AS text) = %s
                    OR LOWER(client_code) = LOWER(%s)
                    OR LOWER(client_name) = LOWER(%s)
                    LIMIT 1
                """, (str(client_id), str(client_id), str(client_id)))
                row = cur.fetchone()
                if not row:
                    return False
                (client_code,) = row

                # Step 1: Get image path and client ID
                cur.execute("""
                    SELECT image_path, client_id FROM asset_images WHERE id = %s
                """, (file_id,))
                row = cur.fetchone()

                if not row:
                    return False  # image not found
                image_path, img_client = row

                if img_client != client_code:
                    return False  # unauthorized delete / wrong client

                full_path = os.path.join(STATIC_ROOT, image_path)
                if os.path.exists(full_path):
                    os.remove(full_path)

                # Step 2: Delete record from DB
                cur.execute("DELETE FROM asset_images WHERE id = %s", (file_id,))
                conn.commit()
                return True
        except Exception as e:
            conn.rollback()
            print("[Delete Image Error]:", e)
            return False
        finally:
            self.db.put_connection(conn)

    async def get_images_for_asset_flexible(
        self,
        client_id: int,                 # numeric from session
        tag_number: str | None = None,
        facility_id: str | None = None,
        guid: str | None = None,
        limit: int = 100,
    ) -> List[dict]:
        """
        Returns rows from asset_images (newest first).
        We assume we got a numeric client_id; we resolve to client_code once
        and use that, because asset_images / asset_mstr store the code.
        """
        # 1) get client_code
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                """, (client_id,))
                row = cur.fetchone()
        finally:
            self.db.put_connection(conn)

        if not row:
            return []

        (client_code,) = row   # e.g. 'masstcs'

        # 2) build query
        if guid:
            sql = """
                SELECT ai.*
                FROM asset_images ai
                JOIN asset_mstr a
                ON LOWER(BTRIM(a.client_id)) = LOWER(BTRIM(ai.client_id))
                AND a.tag_number  = ai.tag_number
                AND a.facility_id = ai.facility_id
                WHERE LOWER(BTRIM(a.client_id)) = LOWER(BTRIM(%(client_id)s))
                AND (a.guid = %(guid)s OR a.asset_guid = %(guid)s)
                ORDER BY ai.uploaded_at DESC, ai.id DESC
                LIMIT %(limit)s
            """
            params = {
                "client_id": client_code,
                "guid": guid,
                "limit": limit,
            }
        else:
            where = ["LOWER(BTRIM(client_id)) = LOWER(BTRIM(%(client_id)s))"]
            if facility_id:
                where.append("facility_id = %(facility_id)s")
            if tag_number:
                where.append("tag_number = %(tag_number)s")

            sql = f"""
                SELECT *
                FROM asset_images
                WHERE {' AND '.join(where)}
                ORDER BY uploaded_at DESC, id DESC
                LIMIT %(limit)s
            """
            params = {
                "client_id": client_code,
                "facility_id": facility_id,
                "tag_number": tag_number,
                "limit": limit,
            }

        return await self.db.fetch_all(sql, params)

    async def transfer_asset(self, client_id: int, tag_number: str,
                            from_facility_id: str, to_facility_id: str,
                            requested_by: str) -> dict:
        if from_facility_id == to_facility_id:
            return {"success": False, "error": "Cannot transfer to the same facility."}

        def db_op():
            # 1) resolve client_code
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT client_code
                        FROM common.clients
                        WHERE client_id = %s
                        LIMIT 1
                    """, (client_id,))
                    row = cur.fetchone()
                    if not row:
                        return {"success": False, "error": "Unknown client"}

                    (client_code,) = row

                    # 2. Check if asset exists at the source facility
                    cur.execute("""
                        SELECT 1
                        FROM asset_mstr
                        WHERE tag_number = %s
                        AND facility_id = %s
                        AND client_id = %s
                    """, (tag_number, from_facility_id, client_code))
                    asset_exists = cur.fetchone()
                    if not asset_exists:
                        return {"success": False, "error": "Asset not found in source facility"}

                    # 3. Insert into asset_transfers
                    cur.execute("""
                        INSERT INTO asset_transfers
                            (tag_number, client_id, from_facility_id, to_facility_id,
                            requested_by, modified_by, status, created_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
                        RETURNING id
                    """, (
                        tag_number, client_code, from_facility_id, to_facility_id,
                        requested_by, requested_by, 'Initiated'
                    ))
                    transfer_id = cur.fetchone()[0]
                    conn.commit()
                    return {
                        "success": True,
                        "message": "Transfer initiated successfully.",
                        "transfer_id": transfer_id
                    }
            except Exception as e:
                conn.rollback()
                return {"success": False, "error": str(e)}
            finally:
                self.db.put_connection(conn)

        return await asyncio.to_thread(db_op)
    
    async def get_asset_history(self, client_id: int, tag_number: str) -> dict:
        def db_op():
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    # resolve code
                    cur.execute("""
                        SELECT client_code
                        FROM common.clients
                        WHERE client_id = %s
                        LIMIT 1
                    """, (client_id,))
                    row = cur.fetchone()
                    if not row:
                        return {"error": "Unknown client", "history": []}
                    (client_code,) = row

                    cur.execute("""
                        SELECT COALESCE(transfer_date, created_at) AS ts,
                            action, from_facility_id, to_facility_id, facility_id, modified_by
                        FROM asset_history
                        WHERE client_id = %s AND tag_number = %s
                        ORDER BY ts DESC
                    """, (client_code, tag_number))
                    rows = cur.fetchall()
                    history = [{
                        "date": (r[0].isoformat() if r[0] else None),
                        "action": r[1],
                        "from_facility": r[2],
                        "to_facility": r[3],
                        "facility_id": r[4],
                        "modified_by": r[5],
                    } for r in rows]
                    return {"history": history}
            except Exception as e:
                return {"error": str(e), "history": []}
            finally:
                self.db.put_connection(conn)

        return await asyncio.to_thread(db_op)

    # --------------------- internal helper ---------------------
    def _wo_log_history(
        self,
        cur,
        *,
        wo_number: str,
        client_id: str,
        actor: Optional[str],
        desc: str,
        old_val: Optional[str],
        new_val: Optional[str],
    ) -> None:
        """Insert only status change logs into work_order_history."""
        cur.execute(
            """
            INSERT INTO work_order_history
                (wo_number, changed_by, change_description, old_value, new_value, client_id)
            VALUES
                (%s, %s, %s, %s, %s, %s)
            """,
            (wo_number, actor or "system", desc, old_val, new_val, client_id),
        )

    async def create_work_order(
        self,
        client_id,
        tag_number,
        facility_id,
        wo_type,
        wo_priority,
        assigned_to_dept,
        dateneeded,
        assigned_technician,
        requester_email=None,
        requester_contact=None,
        requesting_for=None,
        requester_building=None,
        requester_level=None,
        requester_room=None,
        source_wo_number=None,
        image_url=None,
        actor=None,
    ):
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:

                # 1) Convert client_id → client_code (YOUR LOGIC)
                cur.execute(
                    """
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                    """,
                    (client_id,),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown client"}
                (client_code,) = row

                # 2) Convert facility_id → facility_code (YOUR LOGIC)
                fac_str = str(facility_id)
                cur.execute(
                    """
                    SELECT facility_code
                    FROM common.facility
                    WHERE facility_code = %s
                       OR CAST(facility_id AS text) = %s
                    LIMIT 1
                    """,
                    (fac_str, fac_str),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown facility"}
                (facility_code,) = row

                # 3) Optional asset verification (YOUR pattern)
                manufacturer_desc = model_num = serial_num = None
                if tag_number:
                    cur.execute(
                        """
                        SELECT tag_number, manufacturer_desc, model_num, serial_num
                        FROM asset_mstr
                        WHERE tag_number = %s AND facility_id = %s AND client_id = %s
                        """,
                        (tag_number, facility_code, client_code),
                    )
                    asset = cur.fetchone()
                    if not asset:
                        return {"success": False, "error": "Asset not found"}
                    manufacturer_desc, model_num, serial_num = asset[1], asset[2], asset[3]

                # 4) Generate next WO number using your advisory lock logic
                cur.execute(
                    "SELECT pg_advisory_xact_lock(hashtext(%s || '|' || %s))",
                    (client_code, facility_code),
                )
                cur.execute(
                    """
                    SELECT COALESCE(MAX(SPLIT_PART(wo_number,'||',3)::int), 999)
                    FROM work_order
                    WHERE client_id = %s AND facility_id = %s
                    """,
                    (client_code, facility_code),
                )
                last_number = cur.fetchone()[0]
                next_number = last_number + 1
                wo_number = f"{client_code}||{facility_code}||{next_number}"

                # 5) Insert — NO wo_description, NO requestercomments here
                cur.execute(
                    """
                    INSERT INTO work_order (
                        wo_number, wo_type, wo_priority,
                        assetnumber, manufacturername, modelnumber, serialnumber,
                        assignedtodept, client_id, datecreated, facility_id,
                        dateneeded, assigned_technician,
                        requesteremail, requester_contact, requesting_for,
                        requester_building, requester_level, requester_room,
                        source_wo_number, image_url,
                        created_by, last_modified_by
                    )
                    VALUES (
                        %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, CURRENT_TIMESTAMP, %s,
                        %s, %s,
                        %s, %s, %s,
                        %s, %s, %s,
                        %s, %s,
                        %s, %s
                    )
                    """,
                    (
                        wo_number, wo_type, wo_priority,
                        tag_number, manufacturer_desc, model_num, serial_num,
                        assigned_to_dept, client_code, facility_code,
                        dateneeded, assigned_technician,
                        requester_email, requester_contact, requesting_for,
                        requester_building, requester_level, requester_room,
                        source_wo_number, image_url,
                        (actor or "system"),
                        (actor or assigned_technician or "system"),
                    ),
                )

            conn.commit()
            return {"success": True, "wo_number": wo_number}

        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)




    async def update_transfer_status(self, transfer_id, new_status, modified_by) -> dict:
        def db_op():
            conn = self.db.get_connection()
            try:
                with conn.cursor() as cur:
                    # STEP 1: get the transfer row
                    cur.execute("""
                        SELECT tag_number,
                            from_facility_id,
                            to_facility_id,
                            client_id,          -- might be '1' or 'masstcs'
                            approved_by,
                            approved_at,
                            comments,
                            requested_by,
                            status
                        FROM asset_transfers
                        WHERE id = %s
                    """, (transfer_id,))
                    row = cur.fetchone()
                    if not row:
                        return {"success": False, "error": "Transfer record not found"}

                    (tag_number,
                    from_facility_id,
                    to_facility_id,
                    transfer_client_val,
                    approved_by,
                    approved_at,
                    comments,
                    requested_by,
                    current_status) = row

                    # STEP 1a: normalize client to the CODE we use in asset_mstr
                    # transfer_client_val can be '1' or 'masstcs'
                    client_code = None
                    val_str = str(transfer_client_val)
                    if val_str.isdigit():
                        # look up code
                        cur.execute("""
                            SELECT client_code
                            FROM common.clients
                            WHERE client_id = %s
                            LIMIT 1
                        """, (int(val_str),))
                        r_code = cur.fetchone()
                        if not r_code:
                            return {"success": False, "error": "Client not found for transfer"}
                        (client_code,) = r_code
                    else:
                        # looks like a code already
                        client_code = val_str

                    # STEP 2: update transfer row status
                    cur.execute("""
                        UPDATE asset_transfers
                        SET status = %s,
                            modified_by = %s
                        WHERE id = %s
                    """, (new_status, modified_by, transfer_id))

                    # STEP 3: if completed, move the asset + images + history
                    if new_status.strip().lower() == "completed":
                        # 3.1 make sure the asset exists at the old facility
                        cur.execute("""
                            SELECT 1
                            FROM asset_mstr
                            WHERE tag_number = %s
                            AND client_id  = %s
                            AND facility_id = %s
                            LIMIT 1
                        """, (tag_number, client_code, from_facility_id))
                        if not cur.fetchone():
                            return {"success": False, "error": "Original asset record not found"}

                        # 3.2 update asset's facility
                        cur.execute("""
                            UPDATE asset_mstr
                            SET facility_id = %s
                            WHERE tag_number = %s
                            AND client_id  = %s
                            AND facility_id = %s
                        """, (to_facility_id, tag_number, client_code, from_facility_id))

                        # 3.3 update asset_images facility
                        cur.execute("""
                            UPDATE asset_images
                            SET facility_id = %s
                            WHERE tag_number = %s
                            AND client_id  = %s
                            AND facility_id = %s
                        """, (to_facility_id, tag_number, client_code, from_facility_id))

                        # 3.4 move files on disk + fix image_path
                        cur.execute("""
                            SELECT id, image_path
                            FROM asset_images
                            WHERE tag_number = %s
                            AND client_id  = %s
                            AND facility_id = %s
                        """, (tag_number, client_code, to_facility_id))
                        imgs = cur.fetchall() or []

                        for img_id, rel in imgs:
                            if not rel:
                                continue

                            rel_norm = rel.lstrip("/")
                            parts = rel_norm.split("/")

                            # expected: uploads/<client>/<facility>/<tag>/imgN.ext
                            if len(parts) >= 5 and parts[0] == "uploads" and parts[1] == client_code:
                                parts[2] = to_facility_id
                                new_rel = "/".join(parts)
                            else:
                                # fallback
                                new_rel = rel_norm.replace(f"/{from_facility_id}/", f"/{to_facility_id}/", 1)

                            old_full = os.path.join(STATIC_ROOT, rel_norm)
                            new_full = os.path.join(STATIC_ROOT, new_rel)
                            os.makedirs(os.path.dirname(new_full), exist_ok=True)

                            try:
                                os.replace(old_full, new_full)
                            except Exception:
                                import shutil
                                shutil.copy2(old_full, new_full)
                                try:
                                    os.remove(old_full)
                                except Exception:
                                    pass

                            # persist new path
                            cur.execute(
                                "UPDATE asset_images SET image_path = %s WHERE id = %s",
                                (new_rel, img_id)
                            )

                        # 3.5 write history
                        cur.execute("""
                            INSERT INTO asset_history (
                                tag_number,
                                client_id,
                                facility_id,
                                action,
                                modified_by,
                                from_facility_id,
                                to_facility_id,
                                transfer_date,
                                status,
                                approved_by,
                                approved_at,
                                comments,
                                requested_by,
                                created_at
                            ) VALUES (
                                %s, %s, %s, 'Transfer', %s,
                                %s, %s, CURRENT_TIMESTAMP,
                                %s, %s, %s, %s, %s, CURRENT_TIMESTAMP
                            )
                        """, (
                            tag_number,
                            client_code,
                            to_facility_id,
                            modified_by,
                            from_facility_id,
                            to_facility_id,
                            new_status,
                            approved_by,
                            approved_at,
                            comments,
                            requested_by
                        ))

                    conn.commit()
                    return {"success": True, "message": "Transfer status updated."}

            except Exception as e:
                conn.rollback()
                return {"success": False, "error": str(e)}
            finally:
                self.db.put_connection(conn)

        return await asyncio.to_thread(db_op)

    # ====================== LIST WORK ORDERS =====================
    async def get_work_orders(self, client_id: int) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) Resolve numeric client_id -> client_code 
                cur.execute(
                    """
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                    """,
                    (client_id,),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown client"}
                (client_code,) = row

            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(
                    """
                    SELECT
                        wo_number,
                        wo_description,
                        assetnumber,
                        wo_type,
                        wo_priority,
                        assignedtodept,
                        datecreated,
                        dateneeded,
                        assigned_technician,
                        last_modified_by,
                        last_status_changed_by,
                        facility_id,
                        work_order_status,
                        requesteremail,
                        requester_contact,
                        requester_building,
                        requester_floor,
                        requester_level,
                        requester_room,
                        source_wo_number,
                        image_url,
                        created_by
                    FROM work_order
                    WHERE client_id = %s
                    ORDER BY datecreated DESC
                    """,
                    (client_code,),
                )

                rows = cur.fetchall()
                work_orders: List[Dict[str, Any]] = []

                for row in rows:
                    work_orders.append({
                        "wo_number": row["wo_number"],
                        "wo_description": row["wo_description"],
                        "AssetNumber": row["assetnumber"],
                        "tag_number": row["assetnumber"],
                        "WO_Type": row["wo_type"],
                        "WO_Priority": row["wo_priority"],
                        "AssignedToDept": row["assignedtodept"],
                        "DateCreated": row["datecreated"].strftime("%Y-%m-%d %H:%M:%S") if row["datecreated"] else None,
                        "dateneeded": row["dateneeded"].strftime("%Y-%m-%d") if row["dateneeded"] else None,
                        "assigned_technician": row["assigned_technician"],
                        "last_modified_by": row["last_modified_by"],
                        "last_status_changed_by": row["last_status_changed_by"],
                        "facility_id": row["facility_id"],
                        "work_order_status": row["work_order_status"],
                        "requester_email": row["requesteremail"],
                        "requester_contact": row["requester_contact"],
                        "requester_building": row["requester_building"],
                        "requester_floor": row["requester_floor"],
                        "requester_level": row["requester_level"],
                        "requester_room": row["requester_room"],
                        "source_wo_number": row["source_wo_number"],
                        "image_url": row["image_url"],
                        "created_by": row["created_by"],
                    })

                return {"success": True, "work_orders": work_orders}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)

    # ======================= UPDATE WORK ORDER (merged) ===================
    async def update_work_order(
        self,
        client_id,                # numeric client_id
        wo_number,
        wo_type,
        wo_priority,
        assignedtodept,
        dateneeded,
        assigned_technician,
        parts_needed,
        parts_quantity,
        work_order_status,
        requester_email=None,
        requester_contact=None,
        requester_building=None,
        requester_floor=None,
        requester_level=None,
        requester_room=None,
        image_url=None,
        actor=None,
        requesting_for=None,
        work_activity_description=None,   
    ):
        conn = self.db.get_connection()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                # 0) Resolve numeric client_id -> client_code (for work_order table)
                cur.execute(
                    """
                    SELECT client_code
                    FROM common.clients
                    WHERE client_id = %s
                    LIMIT 1
                    """,
                    (client_id,),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Unknown client"}
                client_code = row["client_code"]

                # 1) Lock current record to compare (use client_code)
                cur.execute(
                    """
                    SELECT assigned_technician, work_order_status
                    FROM work_order
                    WHERE client_id = %s AND wo_number = %s
                    FOR UPDATE
                    """,
                    (client_code, wo_number),
                )
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Work order not found"}

                old_tech = row["assigned_technician"]
                old_status = row["work_order_status"]

                status_changed = (old_status or "") != (work_order_status or "")
                tech_changed = (old_tech or "") != (assigned_technician or "")

                # 2) INVENTORY PRE-CHECK
                if parts_needed and parts_needed.lower() != "not required":
                    # 2.1 Get current stock and approval requirement
                    cur.execute(
                        """
                        SELECT available_quantity, purchase_order_approval
                        FROM parts
                        WHERE part_name = %s AND client_id = %s
                        """,
                        (parts_needed, client_id),
                    )
                    row = cur.fetchone()
                    if not row:
                        return {
                            "success": False,
                            "error": f"'{parts_needed}' not found in inventory.",
                        }

                    available_quantity, approval_required = row["available_quantity"], row["purchase_order_approval"]
                    approval_required = approval_required or "not required"

                    # 2.2 Block update if request exceeds stock
                    if parts_quantity > available_quantity:
                        quantity_to_purchase = max(0, parts_quantity - available_quantity)
                        requested_by = (
                            assigned_technician
                            or requester_email
                            or requester_contact
                            or requesting_for
                            or actor
                            or "unknown"
                        )

                        # Check for existing active purchase request
                        cur.execute(
                            """
                            SELECT 1 FROM purchase_history
                            WHERE part = %s AND client_id = %s
                            AND purchase_order_status IN ('Waiting for approval', 'Created')
                            LIMIT 1
                            """,
                            (parts_needed, client_id),
                        )
                        existing = cur.fetchone()

                        if not existing:
                            cur.execute(
                                """
                                INSERT INTO purchase_history (
                                    part, requested_quantity, requested_by,
                                    purchase_order_status, approval_status, client_id, requested_date
                                )
                                VALUES (%s, %s, %s, %s, %s, %s, NOW())
                                """,
                                (
                                    parts_needed,
                                    100 - available_quantity,
                                    requested_by,
                                    "Waiting for approval" if approval_required == "required" else "Created",
                                    "Pending" if approval_required == "required" else "Approved",
                                    client_id,
                                ),
                            )

                            conn.commit()  # commit the purchase request even though WO update is blocked

                            if approval_required == "required":
                                send_email(
                                    subject="🛒 Purchase Request Approval Needed",
                                    message=(
                                        f"A request for {quantity_to_purchase} unit(s) of "
                                        f"'{parts_needed}' has been submitted and needs approval."
                                    ),
                                )

                            return {
                                "success": False,
                                "error": (
                                    f" Only {available_quantity} '{parts_needed}' in stock.\n"
                                    f" Purchase request created (approval: {approval_required})."
                                ),
                            }
                        else:
                            return {
                                "success": False,
                                "error": (
                                    f" Only {available_quantity} '{parts_needed}' in stock.\n"
                                    f" Existing purchase request already in progress. No new request created."
                                ),
                            }

                # 3) UPDATE WORK ORDER
                cur.execute(
                    """
                    UPDATE work_order
                    SET
                        wo_type = %s,
                        wo_priority = %s,
                        assignedtodept = %s,
                        dateneeded = %s,
                        assigned_technician = %s,
                        parts_needed = %s,
                        parts_quantity = %s,
                        work_order_status = %s,
                        requesteremail = %s,
                        requester_contact = %s,
                        requester_building = %s,
                        requester_floor = %s,
                        requester_level = %s,
                        requester_room = %s,
                        image_url = %s,
                        requesting_for = %s,
                        work_activity_description = %s,
                        last_modified_by = %s,
                        last_status_changed_by = CASE WHEN %s THEN %s ELSE last_status_changed_by END,
                        dateupdated = CURRENT_TIMESTAMP
                    WHERE client_id = %s AND wo_number = %s
                    """,
                    (
                        wo_type,
                        wo_priority,
                        assignedtodept,
                        dateneeded,
                        assigned_technician,
                        parts_needed,
                        parts_quantity,
                        work_order_status,
                        requester_email,
                        requester_contact,
                        requester_building,
                        requester_floor,
                        requester_level,
                        requester_room,
                        image_url,
                        requesting_for,
                        work_activity_description,
                        actor,
                        status_changed,
                        actor,
                        client_code,   # use client_code in work_order
                        wo_number,
                    ),
                )

                # 4) Log only status changes (no technician changes)
                if status_changed:
                    self._wo_log_history(
                        cur,
                        wo_number=wo_number,
                        client_id=client_code,  # store code in history to match work_order
                        actor=actor,
                        desc=f'Status changed from "{old_status}" to "{work_order_status}"',
                        old_val=old_status,
                        new_val=work_order_status,
                    )

                # 5) Deduct quantity from parts + auto purchase trigger 
                if parts_needed and parts_needed.lower() != "not required":
                    # 5.1 Deduct quantity
                    cur.execute(
                        """
                        UPDATE parts
                        SET available_quantity = GREATEST(available_quantity - %s, 0)
                        WHERE part_name = %s AND client_id = %s
                        """,
                        (parts_quantity, parts_needed, client_id),
                    )

                    # 5.2 Check threshold AFTER deduction
                    cur.execute(
                        """
                        SELECT available_quantity, COALESCE(purchase_order_approval, 'not required') AS purchase_order_approval
                        FROM parts
                        WHERE part_name = %s AND client_id = %s
                        """,
                        (parts_needed, client_id),
                    )
                    updated_row = cur.fetchone()
                    if updated_row:
                        remaining_quantity = updated_row["available_quantity"]
                        approval_required = updated_row["purchase_order_approval"]

                        if remaining_quantity <= 10:
                            # serialize per (client, part) to avoid duplicate auto-triggers
                            cur.execute(
                                "SELECT pg_advisory_xact_lock(hashtext(%s || '|' || %s))",
                                (str(client_id), parts_needed),
                            )

                            # Recheck existing active request under the lock
                            cur.execute(
                                """
                                SELECT 1 FROM purchase_history
                                WHERE part = %s AND client_id = %s
                                AND purchase_order_status IN ('Waiting for approval', 'Created')
                                LIMIT 1
                                """,
                                (parts_needed, client_id),
                            )
                            already_exists = cur.fetchone()

                            if not already_exists:
                                qty_to_request = max(0, 100 - remaining_quantity)  # target-to-100 restock
                                cur.execute(
                                    """
                                    INSERT INTO purchase_history (
                                        part, requested_quantity, requested_by,
                                        purchase_order_status, approval_status, client_id, requested_date
                                    )
                                    VALUES (%s, %s, %s, %s, %s, %s, NOW())
                                    """,
                                    (
                                        parts_needed,
                                        qty_to_request,
                                        assigned_technician
                                        or requester_email
                                        or requester_contact
                                        or requesting_for
                                        or "auto-trigger",
                                        "Waiting for approval" if approval_required == "required" else "Created",
                                        "Pending" if approval_required == "required" else "Approved",
                                        client_id,
                                    ),
                                )
                                conn.commit()

                                if approval_required == "required":
                                    send_email(
                                        subject="Auto Purchase Triggered",
                                        message=(
                                            f"Stock for '{parts_needed}' dropped to {remaining_quantity}. "
                                            f"Auto purchase request created for {qty_to_request} unit(s). "
                                            f"Waiting for your approval."
                                        ),
                                    )

            conn.commit()
            return {"success": True}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)



    async def get_work_order_types(self) -> List[Dict[str, str]]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT wo_type_cd, wo_type_cd_desc
                    FROM wo_type_code
                    ORDER BY wo_type_cd
                """)
                return [
                    {"wo_type_cd": row[0], "wo_type_cd_desc": row[1]}
                    for row in cur.fetchall()
                ]
        finally:
            self.db.put_connection(conn)

    async def get_work_order_priorities(self) -> List[Dict[str, str]]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT wo_priority_cd, wo_priority_cd_desc
                    FROM wo_priority
                    ORDER BY wo_priority_cd
                """)
                return [
                    {"wo_priority_cd": row[0], "wo_priority_cd_desc": row[1]}
                    for row in cur.fetchall()
                ]
        finally:
            self.db.put_connection(conn)

    async def get_departments(self) -> List[Dict[str, str]]:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT dept_cd, dept_cd_desc
                    FROM dept
                    ORDER BY dept_cd
                """)
                return [
                    {"dept_cd": row[0], "dept_cd_desc": row[1]}
                    for row in cur.fetchall()
                ]
        finally:
            self.db.put_connection(conn)

    async def list_archived_assets(
        self,
        client_value,
        facility_id: str | None = None,
        page: int = 1,
        per_page: int = 20,
    ) -> tuple[list[dict], int]:
        """
        Return archived assets for this client (and optional facility), paged.
        client_value can be 1 / "1" / "masstcs" / "MASSTCS".
        """
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) resolve to the code actually stored in asset_mstr
                client_str = str(client_value)
                cur.execute(
                    """
                    SELECT client_id, client_code
                    FROM common.clients
                    WHERE client_name = %s
                    OR client_code = %s
                    OR CAST(client_id AS text) = %s
                    LIMIT 1
                    """,
                    (client_str, client_str, client_str),
                )
                row = cur.fetchone()
                if not row:
                    return [], 0
                _, client_code = row  # e.g. "masstcs"

                where = ["client_id = %s", "is_archived = TRUE"]
                params = [client_code]
                count_params = [client_code]

                if facility_id:
                    where.append("facility_id = %s")
                    params.append(facility_id)
                    count_params.append(facility_id)

                where_sql = " AND ".join(where)

                # count
                cur.execute(
                    f"SELECT COUNT(*) FROM asset_mstr WHERE {where_sql}",
                    count_params,
                )
                total = cur.fetchone()[0]

                # data
                cur.execute(
                    f"""
                    SELECT tag_number,
                        description,
                        type_desc,
                        facility_id,
                        manufacturer_desc,
                        model_num,
                        equ_status_desc,
                        archived_at,
                        archived_by
                    FROM asset_mstr
                    WHERE {where_sql}
                    ORDER BY archived_at DESC NULLS LAST, tag_number
                    LIMIT %s OFFSET %s
                    """,
                    params + [per_page, (page - 1) * per_page],
                )
                rows = cur.fetchall() or []

                items = [
                    {
                        "tag_number": r[0],
                        "description": r[1],
                        "type_desc": r[2],
                        "facility_id": r[3],
                        "manufacturer_desc": r[4],
                        "model_num": r[5],
                        "equ_status_desc": r[6],
                        "archived_at": r[7].isoformat() if r[7] else None,
                        "archived_by": r[8],
                    }
                    for r in rows
                ]
                return items, total
        finally:
            self.db.put_connection(conn)

    # archive an asset (now with client_id -> client_code resolution)
    async def archive_asset(self, client_id, facility_id, tag_number, archived_by) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) get the code for this id
                client_str = str(client_id)
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_name = %s
                        OR client_code = %s
                        OR CAST(client_id AS text) = %s
                    LIMIT 1
                """, (client_str, client_str, client_str))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Client not found"}
                (client_code,) = row

                # 2) archive in asset_mstr using the code
                cur.execute("""
                    UPDATE asset_mstr a
                    SET is_archived = TRUE,
                        archived_at = NOW(),
                        archived_by = %s,
                        archived_snapshot = to_jsonb(a)  -- keep if you want snapshot
                    WHERE a.client_id = %s
                    AND a.facility_id = %s
                    AND a.tag_number = %s
                    AND a.is_archived = FALSE
                """, (archived_by, client_code, facility_id, tag_number))

                if cur.rowcount != 1:
                    return {"success": False, "error": "Asset not found or already archived"}

            conn.commit()
            return {"success": True}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)


    # restore an archived asset (also resolve first)
    async def restore_archived_asset(self, client_id, facility_id, tag_number) -> dict:
        conn = self.db.get_connection()
        try:
            with conn.cursor() as cur:
                # 1) get the code for this id
                client_str = str(client_id)
                cur.execute("""
                    SELECT client_code
                    FROM common.clients
                    WHERE client_name = %s
                    OR client_code = %s
                    OR CAST(client_id AS text) = %s
                    LIMIT 1
                """, (client_str, client_str, client_str))
                row = cur.fetchone()
                if not row:
                    return {"success": False, "error": "Client not found"}
                (client_code,) = row

                # 2) restore in asset_mstr using the code
                cur.execute("""
                    UPDATE asset_mstr
                    SET is_archived = FALSE,
                        archived_at = NULL,
                        archived_by = NULL,
                        archived_snapshot = NULL
                    WHERE client_id = %s
                    AND facility_id = %s
                    AND tag_number = %s
                    AND is_archived = TRUE
                """, (client_code, facility_id, tag_number))

                if cur.rowcount != 1:
                    return {"success": False, "error": "Archived asset not found"}

            conn.commit()
            return {"success": True}
        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)

    async def create_archive_request(self, tag_number, facility_id, client_id, requested_by) -> dict:
        conn = self.db.get_connection()
        try:
            client_txt = str(client_id)
            with conn.cursor() as cur:
                # 1) Prevent duplicates (pending request already exists)
                cur.execute("""
                    SELECT 1
                    FROM pending_archive_requests
                    WHERE client_id = %s
                    AND facility_id = %s
                    AND tag_number = %s
                    AND status = 'pending'
                    LIMIT 1
                """, (client_txt, facility_id, tag_number))
                if cur.fetchone():
                    # Already pending; treat as success so UI can proceed idempotently
                    already_msg = "Archive request already pending"
                    # Still notify the requester if you want (toggle as needed)
                    # (fall through to send email if you prefer, or return here)
                    return {"success": True, "already_pending": True, "message": already_msg}

                # 2) Create the pending request
                cur.execute("""
                    INSERT INTO pending_archive_requests (
                        tag_number, facility_id, client_id, requested_by, requested_at, status
                    ) VALUES (%s, %s, %s, %s, NOW(), 'pending')
                """, (tag_number, facility_id, client_id, requested_by))

            conn.commit()

        except Exception as e:
            conn.rollback()
            return {"success": False, "error": str(e)}
        finally:
            self.db.put_connection(conn)

        # 3) Email AFTER the commit (so the row really exists)
        try:
            subject = f"[Archive Request Submitted] {tag_number} @ {facility_id}"
            body = (
                f"Hello,\n\n"
                f"Your archive request for asset {tag_number} at {facility_id} "
                f"has been created and is awaiting director approval.\n\n"
                f"Client: {client_id}\n"
                f"Requested by: {requested_by}\n"
                f"Submitted at: {dt.datetime.utcnow().strftime('%Y-%m-%d %H:%M UTC')}\n\n"
                f"Track approvals: http://localhost:8888/archive_approvals\n"
            )

            # Offload to a thread so SMTP doesn't block the event loop
            loop = tornado.ioloop.IOLoop.current()
            loop.run_in_executor(None, send_email, subject, body, requested_by)
            # If you prefer synchronous (simpler), just call: send_email(subject, body, requested_by)

        except Exception as mail_err:
            # Don't fail the API if email fails
            print("Email notification failed:", mail_err)

        return {"success": True}
     

class ConfigService:
    def __init__(self, db: Database):
        self.db = db

    # always expect the real client_id (the one in common.users / common.clients pk)
    async def get_effective_fields(self, client_id: str | int) -> list[dict]:
        client_id = str(client_id)  # db driver will coerce
        q = """
        WITH hard AS (SELECT field_key FROM asset_field_hard_requirements)
        SELECT
            cat.field_key,
            COALESCE(cfg.label_override, cat.label_default) AS label,
            cat.input_type,
            CASE WHEN hard.field_key IS NOT NULL THEN true
                 ELSE COALESCE(cfg.is_enabled, true)
            END AS is_enabled,
            (hard.field_key IS NOT NULL)
              OR COALESCE(cfg.required_override, cat.required_default) AS required,
            COALESCE(cfg.order_index, cat.order_default) AS order_index,
            cat.help_default,
            cat.options_source,
            cat.section_default AS section,
            cat.domain AS domain,
            cat.categories AS categories
        FROM asset_field_catalog cat
        LEFT JOIN client_asset_field_config cfg
          ON cfg.field_key = cat.field_key
         AND cfg.client_id = %(client_id)s
        LEFT JOIN hard ON hard.field_key = cat.field_key
        ORDER BY order_index, cat.field_key;
        """
        return await self.db.fetch_all(q, {"client_id": client_id})

    async def upsert_client_config(self, client_id: str | int, items: list[dict]) -> int:
        client_id = str(client_id)
        cat_rows = await self.db.fetch_all("SELECT field_key FROM asset_field_catalog")
        known = {r["field_key"] for r in cat_rows}

        clean: list[dict] = []
        for it in items:
            fk = it.get("field_key")
            if fk not in known:
                continue
            clean.append(
                {
                    "client_id": client_id,
                    "field_key": fk,
                    "is_enabled": bool(it.get("is_enabled", True)),
                    "order_index": (int(it["order_index"]) if str(it.get("order_index", "")).isdigit() else None),
                    "label": (it.get("label") or None),
                    "required": (None if it.get("required") is None else bool(it["required"])),
                }
            )

        if not clean:
            return 0

        sql = """
        INSERT INTO client_asset_field_config
            (client_id, field_key, is_enabled, order_index, label_override, required_override)
        VALUES (%(client_id)s, %(field_key)s, %(is_enabled)s, %(order_index)s, %(label)s, %(required)s)
        ON CONFLICT (client_id, field_key) DO UPDATE
        SET is_enabled        = EXCLUDED.is_enabled,
            order_index       = EXCLUDED.order_index,
            label_override    = EXCLUDED.label_override,
            required_override = EXCLUDED.required_override,
            updated_at        = now();
        """
        if hasattr(self.db, "transaction"):
            async with self.db.transaction():
                for row in clean:
                    await self.db.execute(sql, row)
            return len(clean)
        else:
            for row in clean:
                await self.db.execute(sql, row)
            return len(clean)

    async def get_catalog(self) -> list[dict]:
        q = """
        SELECT field_key,
               label_default,
               input_type,
               required_default,
               order_default
        FROM asset_field_catalog
        ORDER BY order_default, field_key
        """
        rows = await self.db.fetch_all(q)
        return rows or []

    async def add_to_catalog(
        self,
        field_key: str,
        label_default: str,
        input_type: str,
        required_default: bool = False,
        order_default: int | None = None,
    ) -> dict:
        sql = """
        INSERT INTO asset_field_catalog
            (field_key, label_default, input_type, required_default, order_default)
        VALUES
            (%(field_key)s, %(label_default)s, %(input_type)s, %(required_default)s, %(order_default)s)
        ON CONFLICT (field_key) DO UPDATE
        SET label_default    = EXCLUDED.label_default,
            input_type       = EXCLUDED.input_type,
            required_default = EXCLUDED.required_default,
            order_default    = EXCLUDED.order_default
        RETURNING field_key
        """
        params = {
            "field_key": field_key.strip(),
            "label_default": label_default.strip(),
            "input_type": input_type.strip(),
            "required_default": bool(required_default),
            "order_default": order_default,
        }
        row = await self.db.fetch_one(sql, params)
        return {"success": True, "field_key": row["field_key"]} if row else {"success": False}

    async def set_hard_requirements(self, field_keys: list[str]) -> int:
        keys = [fk.strip() for fk in (field_keys or []) if fk and fk.strip()]
        async with self.db.transaction():
            await self.db.execute("TRUNCATE asset_field_hard_requirements")
            if not keys:
                return 0
            values = ", ".join(["(%s)"] * len(keys))
            sql = f"INSERT INTO asset_field_hard_requirements (field_key) VALUES {values}"
            await self.db.execute(sql, tuple(keys))
        return len(keys)

    async def seed_default_catalog_if_empty(self) -> bool:
        chk = await self.db.fetch_one("SELECT 1 FROM asset_field_catalog LIMIT 1")
        if chk:
            return False

        defaults = [
            ("facility_id",        "Facility",               "select",   True,   10),
            ("tag_number",         "Tag Number",             "text",     True,   20),
            ("description",        "Description",            "textarea", False,  30),
            ("type_desc",          "Type",                   "select",   False,  40),
            ("manufacturer_desc",  "Manufacturer",           "select",   False,  50),
            ("orig_manufacturer_desc","Original Manufacturer","select",  False,  60),
            ("equ_model_name",     "Model Name",             "select",   False,  70),
            ("model_num",          "Model Number",           "select",   False,  80),
            ("serial_num",         "Serial Number",          "text",     True,   90),
            ("equ_status_desc",    "Status",                 "select",   False,  100),
            ("udi_code",           "UDI Code",               "text",     True,   110),
            ("guid",               "GUID",                   "text",     True,   120),
        ]
        async with self.db.transaction():
            for fk, lbl, itype, reqd, order in defaults:
                await self.add_to_catalog(fk, lbl, itype, reqd, order)
            await self.set_hard_requirements(["facility_id", "tag_number", "serial_num", "udi_code", "guid"])
        return True
