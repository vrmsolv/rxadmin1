"""
User Service Unit Tests

Tests for Backend/services/user_service_fastapi.py

These are unit tests with mocked database connections.
For full integration tests, a test database would be required.
"""

import pytest
from unittest.mock import Mock, MagicMock, patch
import bcrypt
import jwt as pyjwt
import datetime as dt

from Backend.services.user_service_fastapi import (
    UserService,
    hash_token,
    new_token,
    _sha256_hex,
    _gen_temp_password,
    send_email,
)


# ============================================================================
# Helper Function Tests
# ============================================================================

class TestHelperFunctions:
    """Tests for standalone helper functions."""

    def test_hash_token_returns_hex_string(self):
        """hash_token should return a hex string."""
        token = "test-token-123"
        result = hash_token(token)

        assert isinstance(result, str)
        assert len(result) == 64  # SHA256 hex is 64 chars
        # Should be consistent
        assert hash_token(token) == result

    def test_hash_token_different_inputs(self):
        """Different inputs should produce different hashes."""
        hash1 = hash_token("token1")
        hash2 = hash_token("token2")

        assert hash1 != hash2

    def test_hash_token_empty_raises(self):
        """Empty token should raise ValueError."""
        with pytest.raises(ValueError, match="token is required"):
            hash_token("")

        with pytest.raises(ValueError, match="token is required"):
            hash_token(None)

    def test_new_token_returns_string(self):
        """new_token should return a URL-safe base64 string."""
        token = new_token()

        assert isinstance(token, str)
        assert len(token) > 0
        # Should be URL-safe (no + or /)
        assert '+' not in token
        assert '/' not in token

    def test_new_token_unique(self):
        """Each call to new_token should return unique value."""
        tokens = [new_token() for _ in range(10)]
        assert len(set(tokens)) == 10  # All unique

    def test_sha256_hex(self):
        """_sha256_hex should return consistent hex hash."""
        data = b"test data"
        result = _sha256_hex(data)

        assert isinstance(result, str)
        assert len(result) == 64
        assert _sha256_hex(data) == result  # Consistent

    def test_sha256_hex_empty(self):
        """Empty/None data should still return valid hash."""
        result1 = _sha256_hex(b"")
        result2 = _sha256_hex(None)

        assert isinstance(result1, str)
        assert len(result1) == 64
        assert result1 == result2

    def test_gen_temp_password_length(self):
        """_gen_temp_password should generate password of specified length."""
        pw10 = _gen_temp_password(10)
        pw20 = _gen_temp_password(20)

        assert len(pw10) == 10
        assert len(pw20) == 20

    def test_gen_temp_password_alphanumeric(self):
        """Generated password should be alphanumeric."""
        pw = _gen_temp_password(100)
        assert pw.isalnum()


# ============================================================================
# Send Email Tests
# ============================================================================

class TestSendEmail:
    """Tests for send_email function."""

    @patch('Backend.services.user_service_fastapi.SMTP_USER', '')
    @patch('Backend.services.user_service_fastapi.SMTP_PASSWORD', '')
    def test_send_email_missing_credentials(self):
        """Should return early if SMTP credentials missing."""
        # Should not raise, just log warning
        send_email("Subject", "Message", "test@example.com")

    @patch('Backend.services.user_service_fastapi.SMTP_USER', 'user@example.com')
    @patch('Backend.services.user_service_fastapi.SMTP_PASSWORD', 'password')
    @patch('Backend.services.user_service_fastapi.smtplib.SMTP')
    def test_send_email_success(self, mock_smtp):
        """Should send email when credentials present."""
        mock_server = MagicMock()
        mock_smtp.return_value.__enter__ = Mock(return_value=mock_server)
        mock_smtp.return_value.__exit__ = Mock(return_value=False)

        send_email("Subject", "Message", "recipient@example.com")

        mock_smtp.assert_called_once()
        mock_server.send_message.assert_called_once()


# ============================================================================
# UserService Tests
# ============================================================================

class TestUserServiceInit:
    """Tests for UserService initialization."""

    def test_init_stores_db(self):
        """UserService should store db reference."""
        mock_db = Mock()
        service = UserService(mock_db)

        assert service.db is mock_db


class TestUserServiceLoginUser:
    """Tests for UserService.login_user method."""

    @pytest.fixture
    def mock_db(self):
        """Create mock database with connection pool."""
        db = Mock()
        conn = Mock()
        cursor = Mock()

        conn.cursor.return_value.__enter__ = Mock(return_value=cursor)
        conn.cursor.return_value.__exit__ = Mock(return_value=False)
        db.get_connection.return_value = conn
        db.put_connection = Mock()

        return db, conn, cursor

    @pytest.mark.asyncio
    async def test_login_missing_email(self, mock_db):
        """Login with empty email should fail."""
        db, conn, cursor = mock_db
        cursor.fetchone.return_value = None  # No user found for empty email

        service = UserService(db)
        result = await service.login_user("", "password")

        assert result["success"] is False
        # Empty email queries DB and returns user_not_found
        assert result["error"] == "user_not_found"

    @pytest.mark.asyncio
    async def test_login_user_not_found(self, mock_db):
        """Login with non-existent user should fail."""
        db, conn, cursor = mock_db
        cursor.fetchone.return_value = None

        service = UserService(db)
        result = await service.login_user("unknown@example.com", "password")

        assert result["success"] is False
        assert result["error"] == "user_not_found"

    @pytest.mark.asyncio
    async def test_login_no_password_set(self, mock_db):
        """Login when user has no password should fail."""
        db, conn, cursor = mock_db
        cursor.fetchone.return_value = (1, 1, "test@example.com", None)

        service = UserService(db)
        result = await service.login_user("test@example.com", "password")

        assert result["success"] is False
        assert result["error"] == "no_password_set"

    @pytest.mark.asyncio
    async def test_login_bad_password(self, mock_db):
        """Login with wrong password should fail."""
        db, conn, cursor = mock_db
        # Create valid bcrypt hash
        valid_hash = bcrypt.hashpw(b"correct_password", bcrypt.gensalt()).decode()
        cursor.fetchone.return_value = (1, 1, "test@example.com", valid_hash)

        service = UserService(db)
        result = await service.login_user("test@example.com", "wrong_password")

        assert result["success"] is False
        assert result["error"] == "bad_password"

    @pytest.mark.asyncio
    async def test_login_success(self, mock_db):
        """Login with correct credentials should succeed."""
        db, conn, cursor = mock_db
        password = "correct_password"
        valid_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        cursor.fetchone.return_value = (1, 1, "test@example.com", valid_hash)

        service = UserService(db)
        result = await service.login_user("test@example.com", password)

        assert result["success"] is True
        assert "token" in result
        assert isinstance(result["token"], str)


class TestUserServiceRegisterUser:
    """Tests for UserService.register_user method."""

    @pytest.fixture
    def mock_db(self):
        """Create mock database."""
        db = Mock()
        conn = Mock()
        cursor = Mock()

        conn.cursor.return_value.__enter__ = Mock(return_value=cursor)
        conn.cursor.return_value.__exit__ = Mock(return_value=False)
        conn.commit = Mock()
        conn.rollback = Mock()
        db.get_connection.return_value = conn
        db.put_connection = Mock()

        return db, conn, cursor

    @pytest.mark.asyncio
    async def test_register_missing_fields(self, mock_db):
        """Register with missing fields should fail."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = await service.register_user("", "client1", "password")
        assert result["success"] is False
        assert result["error"] == "missing_fields"

        result = await service.register_user("test@example.com", None, "password")
        assert result["success"] is False
        assert result["error"] == "missing_fields"

    @pytest.mark.asyncio
    async def test_register_client_not_found(self, mock_db):
        """Register with invalid client_id should fail."""
        db, conn, cursor = mock_db
        cursor.fetchone.return_value = None  # Client not found

        service = UserService(db)
        result = await service.register_user("test@example.com", "invalid_client", "password123")

        assert result["success"] is False
        assert "client_not_found" in result["error"]

    @pytest.mark.asyncio
    async def test_register_user_already_exists(self, mock_db):
        """Register with existing email should fail."""
        db, conn, cursor = mock_db
        # First call returns client_id, second returns None (user exists)
        cursor.fetchone.side_effect = [(1,), None]

        service = UserService(db)
        result = await service.register_user("existing@example.com", 1, "password123")

        assert result["success"] is False
        assert result["error"] == "user_already_exists"

    @pytest.mark.asyncio
    async def test_register_role_not_found(self, mock_db):
        """Register when Technician role missing should fail."""
        db, conn, cursor = mock_db
        # Client found, user created, but role not found
        cursor.fetchone.side_effect = [(1,), (1,), None]

        service = UserService(db)
        result = await service.register_user("test@example.com", 1, "password123")

        assert result["success"] is False
        assert "roles_table_missing" in result["error"]

    @pytest.mark.asyncio
    async def test_register_success(self, mock_db):
        """Register with valid data should succeed."""
        db, conn, cursor = mock_db
        # Client found, user created, role found
        cursor.fetchone.side_effect = [(1,), (1,), (1,)]

        service = UserService(db)
        result = await service.register_user("new@example.com", 1, "password123")

        assert result["success"] is True
        conn.commit.assert_called()


class TestUserServiceVerifyJWT:
    """Tests for UserService.verify_jwt static method."""

    def test_verify_jwt_valid_token(self):
        """Valid JWT should be decoded successfully."""
        from Backend.modules.common.config import SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE

        now = dt.datetime.now(dt.timezone.utc)
        payload = {
            "sub": "test@example.com",
            "iat": int(now.timestamp()),
            "exp": int((now + dt.timedelta(hours=1)).timestamp()),
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
        }
        token = pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)

        result = UserService.verify_jwt(token)

        assert result["sub"] == "test@example.com"

    def test_verify_jwt_expired_token(self):
        """Expired JWT should raise exception."""
        from Backend.modules.common.config import SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE

        now = dt.datetime.now(dt.timezone.utc)
        payload = {
            "sub": "test@example.com",
            "iat": int((now - dt.timedelta(hours=2)).timestamp()),
            "exp": int((now - dt.timedelta(hours=1)).timestamp()),  # Expired
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
        }
        token = pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)

        with pytest.raises(pyjwt.ExpiredSignatureError):
            UserService.verify_jwt(token)


class TestUserServicePasswordReset:
    """Tests for password reset methods."""

    @pytest.fixture
    def mock_db(self):
        """Create mock database."""
        db = Mock()
        conn = Mock()
        cursor = Mock()

        conn.cursor.return_value.__enter__ = Mock(return_value=cursor)
        conn.cursor.return_value.__exit__ = Mock(return_value=False)
        conn.commit = Mock()
        conn.rollback = Mock()
        db.get_connection.return_value = conn
        db.put_connection = Mock()

        return db, conn, cursor

    def test_request_password_reset_empty_email(self, mock_db):
        """Empty email should return error."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = service.request_password_reset("")

        assert result["ok"] is False
        assert result["found"] is False

    def test_reset_password_empty_inputs(self, mock_db):
        """Empty token/password should return error."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = service.reset_password("", "password")
        assert result["ok"] is False

        result = service.reset_password("token", "")
        assert result["ok"] is False

    def test_reset_password_short_password(self, mock_db):
        """Password less than 8 chars should fail."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = service.reset_password("valid_token", "short")

        assert result["ok"] is False
        assert "8 characters" in result["message"]


class TestUserServiceEmailOTP:
    """Tests for email OTP methods."""

    @pytest.fixture
    def mock_db(self):
        """Create mock database."""
        db = Mock()
        conn = Mock()
        cursor = Mock()

        conn.cursor.return_value.__enter__ = Mock(return_value=cursor)
        conn.cursor.return_value.__exit__ = Mock(return_value=False)
        conn.commit = Mock()
        db.get_connection.return_value = conn
        db.put_connection = Mock()

        return db, conn, cursor

    @pytest.mark.asyncio
    async def test_create_email_otp_missing_email(self, mock_db):
        """Empty email should return error."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = await service.create_email_otp("")

        assert result["success"] is False
        assert result["error"] == "missing_email"

    @pytest.mark.asyncio
    async def test_verify_email_otp_missing_inputs(self, mock_db):
        """Missing email/code should return error."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = await service.verify_email_otp("", "123456")
        assert result["success"] is False
        assert result["error"] == "missing"

        result = await service.verify_email_otp("test@example.com", "")
        assert result["success"] is False
        assert result["error"] == "missing"


class TestUserServiceIssueSession:
    """Tests for issue_internal_session method."""

    @pytest.fixture
    def mock_db(self):
        """Create mock database."""
        db = Mock()
        conn = Mock()
        cursor = Mock()

        conn.cursor.return_value.__enter__ = Mock(return_value=cursor)
        conn.cursor.return_value.__exit__ = Mock(return_value=False)
        conn.commit = Mock()
        conn.rollback = Mock()
        db.get_connection.return_value = conn
        db.put_connection = Mock()

        return db, conn, cursor

    @pytest.mark.asyncio
    async def test_issue_session_missing_inputs(self, mock_db):
        """Missing email/client_id should return error."""
        db, conn, cursor = mock_db
        service = UserService(db)

        result = await service.issue_internal_session("", 1)
        assert result["success"] is False

        result = await service.issue_internal_session("test@example.com", None)
        assert result["success"] is False

    @pytest.mark.asyncio
    async def test_issue_session_user_not_found(self, mock_db):
        """Non-existent user should return error."""
        db, conn, cursor = mock_db
        cursor.fetchone.return_value = None

        service = UserService(db)
        result = await service.issue_internal_session("unknown@example.com", 1)

        assert result["success"] is False
        assert result["error"] == "user_not_found"
