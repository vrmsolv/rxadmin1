# routes/mfa.py
import os, base64, io
import tornado.web
import qrcode
import pyotp
from ...common.base import BaseApiHandler
ENABLE_MASTER_BYPASS = os.getenv("DEV_ENABLE_MASTER_MFA_BYPASS", "false").lower() == "true"
MASTER_MFA_BYPASS    = os.getenv("DEV_MASTER_MFA_BYPASS", "123987")


# ---------- Helpers (inline) ----------
def totp_new_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode("utf-8")

def totp_uri(secret: str, email: str, issuer="RxTest") -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=issuer)

def totp_verify(secret: str, code: str) -> bool:
    try:
        return pyotp.TOTP(secret).verify((code or "").strip(), valid_window=1)
    except Exception:
        return False



# ---------- Pages ----------
class MfaEnrollPage(BaseApiHandler):
    def get(self):
        pending = self.get_secure_cookie("pending_user_email")
        if not pending:
            self.redirect("/"); return
        email = pending.decode()

        conn = self.application.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT mfa_totp_secret, mfa_enabled
                    FROM users WHERE lower(email)=%s
                """, (email.lower(),))
                row = cur.fetchone()
                existing_secret = row[0] if row else None
                mfa_enabled = bool(row and row[1])

                # If already enrolled, go to challenge
                if mfa_enabled and existing_secret:
                    self.redirect("/mfa"); return

                # Create a secret only if absent
                if not existing_secret:
                    secret = totp_new_secret()
                    cur.execute("""
                        UPDATE users SET mfa_totp_secret=%s
                        WHERE lower(email)=%s
                    """, (secret, email.lower()))
                    conn.commit()
                else:
                    secret = existing_secret
        finally:
            self.application.db.put_connection(conn)

        # make QR for current secret
        uri = totp_uri(secret, email, issuer="RxTest")
        buf = io.BytesIO()
        qrcode.make(uri, box_size=6, border=2).save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode()

        # Return JSON for React
        if self.request.headers.get("Accept", "").startswith("application/json"):
            self.set_header("Content-Type", "application/json")
            self.write({
                "success": True,
                "data": {
                    "secret": secret,
                    "otpauth_url": uri,
                    "qr_base64": b64
                }
            })
            return

        self.set_header("Content-Type", "text/html; charset=utf-8")
        self.write(f"""
<!doctype html><html><body>
  <h1>Enroll MFA</h1>
  <p>Scan with Google Authenticator, then enter the 6-digit code.</p>
  <img src="data:image/png;base64,{b64}" alt="QR"/>
  <form id="f" method="POST" action="/api/mfa/enroll/verify">
    <input name="code" placeholder="123456" autocomplete="one-time-code" required/>
    <button>Verify & Enable</button>
  </form>
</body></html>
        """)

class MfaChallengePage(tornado.web.RequestHandler):
    def get(self):
        pending = self.get_secure_cookie("pending_user_email")
        if not pending:
            self.redirect("/"); return

        email = pending.decode().strip()
        import tornado.escape
        safe_email = tornado.escape.xhtml_escape(email)

        self.set_header("Content-Type", "text/html; charset=utf-8")
        self.write(f"""
<!doctype html><html><body>
  <h1>Enter MFA Code</h1>

  <form id="verifyForm" method="POST" action="/api/mfa/verify">
    <input name="code" id="codeInput" placeholder="123456" autocomplete="one-time-code" required/>
    <button id="verifyBtn" type="submit">Verify</button>
    <p id="verifyStatus" style="margin:8px 0 0; font-family:system-ui, sans-serif;"></p>
  </form>

  <br/>

  <button id="emailCodeBtn" type="button">Email me the code</button>
  <p id="emailStatus" style="margin-top:8px; font-family:system-ui, sans-serif;"></p>

  <script>
    const EMAIL = "{safe_email}";
    const emailBtn = document.getElementById('emailCodeBtn');
    const emailStatus = document.getElementById('emailStatus');

    emailBtn.onclick = async () => {{
      emailBtn.disabled = true;
      emailStatus.style.color = '#333';
      emailStatus.textContent = 'Sending code…';
      try {{
        const res = await fetch('/api/mfa/send_code', {{
          method: 'POST',
          credentials: 'same-origin'
        }});
        const data = await res.json().catch(() => ({{}}));
        if (res.ok && (data.success || data.message)) {{
          emailStatus.style.color = '#2e7d32'; // green
          emailStatus.textContent = `Email sent to ${{
            EMAIL
          }}`;
        }} else {{
          emailStatus.style.color = '#c62828'; // red
          emailStatus.textContent = 'Failed to send email' + (data.error ? `: ${{data.error}}` : '');
        }}
      }} catch (e) {{
        emailStatus.style.color = '#c62828';
        emailStatus.textContent = 'Network error sending email';
      }} finally {{
        emailBtn.disabled = false;
      }}
    }};

    // Intercept Verify submit to show inline errors
    const form = document.getElementById('verifyForm');
    const verifyBtn = document.getElementById('verifyBtn');
    const verifyStatus = document.getElementById('verifyStatus');
    const codeInput = document.getElementById('codeInput');

    form.addEventListener('submit', async (e) => {{
      e.preventDefault();
      const code = (codeInput.value || '').trim();
      if (!code) {{
        verifyStatus.style.color = '#c62828';
        verifyStatus.textContent = 'Please enter the code.';
        return;
      }}

      verifyBtn.disabled = true;
      verifyStatus.style.color = '#333';
      verifyStatus.textContent = 'Verifying…';

      try {{
        const res = await fetch('/api/mfa/verify', {{
          method: 'POST',
          credentials: 'same-origin',
          headers: {{
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          }},
          body: JSON.stringify({{ code }})
        }});

        const data = await res.json().catch(() => ({{}}));

        if (res.ok && data.success) {{
          // success → go to modules licensing screen
          window.location.href = data.redirect || '/modules';
          return;
        }}

        // Not OK → show inline message
        const err = (data && data.error) || 'bad_code';
        verifyStatus.style.color = '#c62828';

        if (err === 'bad_code') {{
          verifyStatus.textContent = 'Invalid code. Please try again.';
        }} else if (err === 'expired') {{
          verifyStatus.textContent = 'Code expired. Please click "Email me the code" to get a new one.';
        }} else if (err === 'no_code') {{
          verifyStatus.textContent = 'No code found. Please request a new code.';
        }} else if (err === 'missing_code' || err === 'missing') {{
          verifyStatus.textContent = 'Please enter the code.';
        }} else {{
          verifyStatus.textContent = 'Verification failed: ' + err;
        }}
      }} catch (e) {{
        verifyStatus.style.color = '#c62828';
        verifyStatus.textContent = 'Network error verifying code.';
      }} finally {{
        verifyBtn.disabled = false;
      }}
    }});
  </script>
</body></html>
        """)


# ---------- APIs ----------
class MfaEnrollVerifyApi(BaseApiHandler):
    async def post(self):
        email_cookie = self.get_secure_cookie("pending_user_email")
        if not email_cookie:
            self.set_status(400); self.write({"success": False, "error": "no_pending_user"}); return
        email = email_cookie.decode()

        # accept both JSON and form
        code = (self.get_body_argument("code", None) or "").strip()
        if not code:
            try:
                import tornado.escape
                data = tornado.escape.json_decode(self.request.body or "{}")
                code = (data.get("code") or "").strip()
            except Exception:
                pass

        if not code:
            self.set_status(400); self.write({"success": False, "error": "missing_code"}); return

        conn = self.application.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT mfa_totp_secret FROM users WHERE lower(email)=%s", (email.lower(),))
                row = cur.fetchone()
                if not row or not row[0]:
                    self.set_status(400); self.write({"success": False, "error": "no_secret"}); return
                secret = row[0]
                if not totp_verify(secret, code):
                    self.set_status(401); self.write({"success": False, "error": "bad_code"}); return
                
                # Enable MFA after successful verification
                cur.execute("UPDATE users SET mfa_enabled=TRUE WHERE lower(email)=%s", (email.lower(),))
                
                # Get client_id for session issuance
                cur.execute("SELECT client_id FROM users WHERE lower(email)=%s", (email.lower(),))
                row = cur.fetchone()
                if not row or not row[0]:
                    self.set_status(400)
                    self.write({"success": False, "error": "user_missing_client"})
                    return
                client_id = row[0]
            conn.commit()
        finally:
            self.application.db.put_connection(conn)

        # Issue session + JWT
        result = await self.user_service.issue_internal_session(email, client_id)
        if not result.get("success"):
            self.set_status(500)
            self.write(result)
            return

        token = result["token"]

        # Set signed HttpOnly cookie; clear pending cookie
        self.set_secure_cookie("token", token, httponly=True, samesite="Lax", path="/")
        self.clear_cookie("pending_user_email", path="/")

        # FIX 2: Return JSON with token instead of redirect
        self.write({"success": True, "redirect": "/mfa", "token": token})


# make sure pyotp is imported at the top of this file:
# import pyotp

class MfaVerifyApi(BaseApiHandler):
    async def post(self):
        print("[/api/mfa/verify] hit")

        # 1) Identify who is finishing MFA
        email_cookie = self.get_secure_cookie("pending_user_email")
        if not email_cookie:
            self.set_status(400)
            self.write({"success": False, "error": "no_pending_user"})
            return
        email = email_cookie.decode().strip().lower()

        # 2) Get code (form or JSON)
        code = (self.get_body_argument("code", None) or "").strip()
        if not code:
            try:
                import tornado.escape
                data = tornado.escape.json_decode(self.request.body or "{}")
                code = (data.get("code") or "").strip()
            except Exception:
                pass
        if not code:
            self.set_status(400)
            self.write({"success": False, "error": "missing_code"})
            return

        # 3) Verify in this order: master bypass → email OTP → TOTP
        verified = False

        # (A) master bypass (DEV ONLY) and Delete this in production!
        if ENABLE_MASTER_BYPASS and code == MASTER_MFA_BYPASS:
            verified = True
            

        # (B) email OTP (only if not already verified)
        if not verified:
            email_ok = await self.user_service.verify_email_otp(email, code)
            verified = bool(email_ok.get("success"))

        # (C) TOTP fallback (only if not already verified)
        if not verified:
            conn = self.application.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        SELECT mfa_totp_secret, mfa_enabled
                        FROM users
                        WHERE lower(email)=%s
                    """, (email,))
                    row = cur.fetchone()
                    secret, enabled = (row[0], bool(row[1])) if row else (None, False)

                if enabled and secret:
                    verified = bool(pyotp.TOTP(secret).verify(code.strip(), valid_window=1))
            finally:
                self.application.db.put_connection(conn)


        if not verified:
            self.set_status(401)
            self.write({"success": False, "error": "bad_code"})
            return

        # 4) Look up client_id for this user
        conn = self.application.db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT client_id FROM users WHERE lower(email)=%s",
                    (email,)
                )
                row = cur.fetchone()
                if not row or not row[0]:
                    self.set_status(400)
                    self.write({"success": False, "error": "user_missing_client"})
                    return
                client_id = row[0]
        finally:
            self.application.db.put_connection(conn)

        # 5) Issue session + JWT
        result = await self.user_service.issue_internal_session(email, client_id)
        if not result.get("success"):
            self.set_status(500)
            self.write(result)
            return

        token = result["token"]

        # 6) Set signed HttpOnly cookie for server-side auth; clear pending cookie
        self.set_secure_cookie("token", token, httponly=True, samesite="Lax", path="/")
        self.clear_cookie("pending_user_email", path="/")

        # 7) JSON callers vs form POST
        accept = (self.request.headers.get("Accept") or "").lower()
        is_json = "application/json" in accept or "fetch" in (self.request.headers.get("Sec-Fetch-Mode","").lower())

        if is_json:
            # FIX 1: Add token to JSON response
            self.write({"success": True, "redirect": "/modules", "token": token})
            return

        self.set_header("Content-Type", "text/html; charset=utf-8")
        self.write("""
<!doctype html><html><head><meta charset="utf-8"><title>Signed in</title></head>
<body><script>window.location.href='/modules';</script></body></html>
        """)


class MfaSendCodeApi(BaseApiHandler):
    async def post(self):
        email_cookie = self.get_secure_cookie("pending_user_email")
        if not email_cookie:
            self.set_status(400); self.write({"success": False, "error": "no_pending_user"}); return
        email = email_cookie.decode().strip().lower()

        # 10-minute OTP
        result = await self.user_service.create_email_otp(email, ttl_seconds=600)
        if result.get("success"):
            self.write({"success": True, "message": "A verification code was sent to your email."})
        else:
            self.set_status(400); self.write(result)



def get_mfa_api_routes(user_service, asset_service):
    common_args = dict(user_service=user_service, asset_service=asset_service)
    return [
        (r"/api/mfa/enroll",            MfaEnrollPage, common_args),
        (r"/api/mfa",                   MfaChallengePage),
        (r"/api/mfa/enroll/verify", MfaEnrollVerifyApi, common_args),
        (r"/api/mfa/verify",        MfaVerifyApi,      common_args),
        (r"/api/mfa/send_code", MfaSendCodeApi, common_args),
]