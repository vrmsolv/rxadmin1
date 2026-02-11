# Backend/tests/conftest.py
"""
Shared pytest fixtures for Backend tests.

Provides:
- FastAPI test client with mocked services
- Mock database and user service
- Test user data and JWT tokens
"""

import pytest
import jwt as pyjwt
from datetime import datetime, timezone, timedelta
from typing import Generator

from fastapi.testclient import TestClient
from httpx import AsyncClient, ASGITransport

from Backend.modules.common.config import SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE


# ---------------------------------------------------------------------------
# Test Data
# ---------------------------------------------------------------------------
TEST_USER = {
    "user_id": 1,
    "email": "test@example.com",
    "client_id": 1,
    "role": "technician",
    "is_active": True,
    "mfa_enabled": False,
    "password_changed_at": datetime.now(timezone.utc),  # Avoid password expiration in tests
}

TEST_ADMIN = {
    "user_id": 2,
    "email": "admin@example.com",
    "client_id": 1,
    "role": "admin",
    "is_active": True,
    "mfa_enabled": True,
    "password_changed_at": datetime.now(timezone.utc),  # Avoid password expiration in tests
}

TEST_DIRECTOR = {
    "user_id": 3,
    "email": "director@example.com",
    "client_id": 1,
    "role": "director",
    "is_active": True,
    "mfa_enabled": True,
    "password_changed_at": datetime.now(timezone.utc),  # Avoid password expiration in tests
}


# ---------------------------------------------------------------------------
# JWT Token Generation
# ---------------------------------------------------------------------------
def create_test_token(user: dict, expired: bool = False) -> str:
    """Generate a JWT token for testing."""
    now = datetime.now(timezone.utc)
    if expired:
        exp = now - timedelta(hours=1)
    else:
        exp = now + timedelta(hours=12)

    payload = {
        "sub": user["email"],
        "user_id": user["user_id"],
        "email": user["email"],
        "client_id": user["client_id"],
        "role": user.get("role", "technician"),
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }
    return pyjwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)


@pytest.fixture
def test_user_token() -> str:
    """Valid JWT token for test user."""
    return create_test_token(TEST_USER)


@pytest.fixture
def test_admin_token() -> str:
    """Valid JWT token for admin user."""
    return create_test_token(TEST_ADMIN)


@pytest.fixture
def test_director_token() -> str:
    """Valid JWT token for director user."""
    return create_test_token(TEST_DIRECTOR)


@pytest.fixture
def expired_token() -> str:
    """Expired JWT token."""
    return create_test_token(TEST_USER, expired=True)


# ---------------------------------------------------------------------------
# Mock Database
# ---------------------------------------------------------------------------
class MockCursor:
    """Mock database cursor that returns appropriate data based on queries."""

    def __init__(self):
        self.query = None
        self.params = None
        self._results = []
        self._fetchone_result = None

    def execute(self, query: str, params: tuple = None):
        self.query = query
        self.params = params

        # Smart mocking: return appropriate data based on query
        query_lower = query.lower()

        if params and len(params) > 0:
            email_param = str(params[0]).lower() if params[0] else ""

            # Login query - get user info
            if "from common.users" in query_lower and "email" in query_lower:
                if email_param == TEST_USER["email"]:
                    # Return: user_id, client_id, auth_method, mfa_enabled
                    if "password_changed_at" in query_lower:
                        self._fetchone_result = (
                            TEST_USER["user_id"],
                            TEST_USER["client_id"],
                            TEST_USER.get("mfa_enabled", False),
                            TEST_USER.get("password_changed_at"),
                        )
                    else:
                        self._fetchone_result = (
                            TEST_USER["user_id"],
                            TEST_USER["client_id"],
                            "local",  # auth_method
                            TEST_USER.get("mfa_enabled", False),
                        )
                elif email_param == TEST_ADMIN["email"]:
                    self._fetchone_result = (
                        TEST_ADMIN["user_id"],
                        TEST_ADMIN["client_id"],
                        "local",
                        TEST_ADMIN.get("mfa_enabled", True),
                    )
                else:
                    self._fetchone_result = None

            # Session queries
            elif "from common.sessions" in query_lower:
                # For session checks, return that session exists
                self._fetchone_result = (1,)

            # Lockout check query
            elif "failed_attempts" in query_lower and "locked_until" in query_lower:
                # Return: failed_attempts=0, locked_until=None (not locked)
                self._fetchone_result = (0, None)

    def fetchone(self):
        return self._fetchone_result

    def fetchall(self):
        return self._results

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass


class MockConnection:
    """Mock database connection."""

    def __init__(self):
        self.cursor_instance = MockCursor()
        self._committed = False
        self._rolled_back = False

    def cursor(self, cursor_factory=None):
        return self.cursor_instance

    def commit(self):
        self._committed = True

    def rollback(self):
        self._rolled_back = True


class MockDatabase:
    """Mock database pool."""

    def __init__(self):
        self.connection = MockConnection()

    def get_connection(self):
        return self.connection

    def put_connection(self, conn):
        pass


@pytest.fixture
def mock_db() -> MockDatabase:
    """Mock database fixture."""
    return MockDatabase()


# ---------------------------------------------------------------------------
# Mock User Service
# ---------------------------------------------------------------------------
class MockUserService:
    """Mock user service for testing."""

    def __init__(self, db=None):
        self.db = db or MockDatabase()

    async def login_user(self, email: str, password: str) -> dict:
        if email == TEST_USER["email"] and password == "validpassword":
            return {"success": True, "token": create_test_token(TEST_USER)}
        return {"success": False, "error": "Invalid credentials"}

    async def register_user(self, email: str, client_id: int, password: str) -> dict:
        if email == "existing@example.com":
            return {"success": False, "error": "user_already_exists"}
        return {"success": True}

    def get_user_context(self, email: str) -> dict:
        if email == TEST_USER["email"]:
            return {
                "email": TEST_USER["email"],
                "client_id": TEST_USER["client_id"],
                "role": TEST_USER["role"],
                "manager_facilities": [],
                "can_transfer": False,
                "can_archive": False,
                "can_asset_add": False,
                "can_asset_approve": False,
            }
        if email == TEST_ADMIN["email"]:
            return {
                "email": TEST_ADMIN["email"],
                "client_id": TEST_ADMIN["client_id"],
                "role": TEST_ADMIN["role"],
                "manager_facilities": [],
                "can_transfer": True,
                "can_archive": True,
                "can_asset_add": True,
                "can_asset_approve": True,
            }
        if email == TEST_DIRECTOR["email"]:
            return {
                "email": TEST_DIRECTOR["email"],
                "client_id": TEST_DIRECTOR["client_id"],
                "role": TEST_DIRECTOR["role"],
                "manager_facilities": [],
                "can_transfer": True,
                "can_archive": True,
                "can_asset_add": True,
                "can_asset_approve": True,
            }
        return None

    async def issue_internal_session(self, email: str, client_id: int) -> dict:
        return {
            "success": True,
            "token": create_test_token({"user_id": 1, "email": email, "client_id": client_id}),
            "user": {"email": email, "client_id": client_id, "role": "technician"},
        }

    def request_password_reset(self, email: str, base_url: str = None) -> dict:
        if email == TEST_USER["email"]:
            return {"ok": True, "found": True, "message": "Reset link sent."}
        return {"ok": False, "found": False, "message": "Email not found."}

    def reset_password(self, token: str, password: str) -> dict:
        if token == "valid_reset_token":
            return {"ok": True, "message": "Password updated."}
        return {"ok": False, "message": "Invalid token."}


@pytest.fixture
def mock_user_service(mock_db) -> MockUserService:
    """Mock user service fixture."""
    return MockUserService(mock_db)


# ---------------------------------------------------------------------------
# Mock License Service
# ---------------------------------------------------------------------------
class MockLicenseService:
    """Mock license service for testing."""

    async def get_client_modules(self, client_id: int) -> dict:
        return {
            "rxasset": {"name": "RxAsset", "licensed": True},
            "rxlabel": {"name": "RxLabel", "licensed": False},
        }

    async def get_user_modules(self, user_id: int, client_id: int = None, facility_id: int = None) -> dict:
        return {
            "rxasset": {"name": "RxAsset", "licensed": True},
            "rxlabel": {"name": "RxLabel", "licensed": False},
        }

    async def is_licensed(self, client_id: int, module_name: str) -> bool:
        licensed_modules = {"rxasset"}
        return module_name.lower() in licensed_modules

    async def is_user_licensed(self, user_id: int, module_name: str, client_id: int = None, facility_id: int = None) -> bool:
        licensed_modules = {"rxasset"}
        return module_name.lower() in licensed_modules


@pytest.fixture
def mock_license_service() -> MockLicenseService:
    """Mock license service fixture."""
    return MockLicenseService()


# ---------------------------------------------------------------------------
# Test App (without lifespan to avoid DB connection)
# ---------------------------------------------------------------------------
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from Backend.modules.common.routes.auth_api_fastapi import router as auth_router
from Backend.modules.common.routes.mfa_api_fastapi import router as mfa_router
from Backend.modules.licensing.routes.license_api_fastapi import router as licensing_router


def create_test_app(mock_db, mock_user_service, mock_license_service) -> FastAPI:
    """Create a test FastAPI app with mocked services (no DB startup)."""
    test_app = FastAPI(title="Backend API Test", version="0.1.0")

    # CORS middleware
    test_app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Inject mocks into app.state
    test_app.state.db = mock_db
    test_app.state.user_service = mock_user_service
    test_app.state.license_service = mock_license_service

    # Include routers
    test_app.include_router(licensing_router, prefix="/api", tags=["Licensing"])
    test_app.include_router(auth_router, prefix="/api", tags=["Auth"])
    test_app.include_router(mfa_router)

    return test_app


# ---------------------------------------------------------------------------
# Test Client Fixtures
# ---------------------------------------------------------------------------
@pytest.fixture
def client(mock_db, mock_user_service, mock_license_service) -> Generator[TestClient, None, None]:
    """
    Synchronous test client with mocked services.
    Use for simple endpoint tests.
    """
    test_app = create_test_app(mock_db, mock_user_service, mock_license_service)

    with TestClient(test_app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
async def async_client(mock_db, mock_user_service, mock_license_service) -> AsyncClient:
    """
    Async test client with mocked services.
    Use for async endpoint tests.
    """
    test_app = create_test_app(mock_db, mock_user_service, mock_license_service)

    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


# ---------------------------------------------------------------------------
# Pytest Configuration
# ---------------------------------------------------------------------------
def pytest_configure(config):
    """Register custom markers."""
    config.addinivalue_line("markers", "slow: marks tests as slow")
    config.addinivalue_line("markers", "integration: marks tests requiring real DB")
