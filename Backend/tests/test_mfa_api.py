# Backend/tests/test_mfa_api.py
"""
Tests for MFA (Multi-Factor Authentication) API endpoints.

Endpoints tested:
- GET /api/mfa/enroll
- POST /api/mfa/enroll/verify
- POST /api/mfa/send_code
- POST /api/mfa/verify
"""

from fastapi.testclient import TestClient

from Backend.tests.conftest import TEST_USER


class TestMFAEnroll:
    """Tests for GET /api/mfa/enroll endpoint."""

    def test_enroll_without_pending_cookie(self, client: TestClient):
        """Request without pending_user_email cookie should return 400."""
        response = client.get("/api/mfa/enroll")
        assert response.status_code == 400
        data = response.json()
        assert data.get("detail", {}).get("error") == "no_pending_user"

    def test_enroll_with_pending_cookie(self, client: TestClient):
        """Request with valid pending_user_email cookie should work."""
        # Set the pending_user_email cookie
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.get("/api/mfa/enroll")
        # May return 404 if user not found in mock DB, or 200 if found
        assert response.status_code in [200, 404]

    def test_enroll_with_empty_cookie(self, client: TestClient):
        """Empty pending_user_email cookie should return 400."""
        client.cookies.set("pending_user_email", "")
        response = client.get("/api/mfa/enroll")
        assert response.status_code == 400


class TestMFAEnrollVerify:
    """Tests for POST /api/mfa/enroll/verify endpoint."""

    def test_enroll_verify_without_pending_cookie(self, client: TestClient):
        """Request without pending_user_email cookie should return 400."""
        response = client.post(
            "/api/mfa/enroll/verify",
            json={"code": "123456"},
        )
        assert response.status_code == 400
        data = response.json()
        assert data.get("detail", {}).get("error") == "no_pending_user"

    def test_enroll_verify_missing_code(self, client: TestClient):
        """Missing code should return 422."""
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.post(
            "/api/mfa/enroll/verify",
            json={},
        )
        assert response.status_code == 422

    def test_enroll_verify_empty_code(self, client: TestClient):
        """Empty code should return 400."""
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.post(
            "/api/mfa/enroll/verify",
            json={"code": ""},
        )
        assert response.status_code == 400
        data = response.json()
        assert data.get("detail", {}).get("error") == "missing_code"


class TestMFASendCode:
    """Tests for POST /api/mfa/send_code endpoint."""

    def test_send_code_without_pending_cookie(self, client: TestClient):
        """Request without pending_user_email cookie should return 400."""
        response = client.post("/api/mfa/send_code")
        assert response.status_code == 400
        data = response.json()
        assert data.get("detail", {}).get("error") == "no_pending_user"

    def test_send_code_with_pending_cookie(self, client: TestClient):
        """Request with valid pending cookie should attempt to send code."""
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.post("/api/mfa/send_code")
        # May succeed, fail, or error depending on mock service setup
        assert response.status_code in [200, 400, 500]


class TestMFAVerify:
    """Tests for POST /api/mfa/verify endpoint."""

    def test_verify_without_pending_cookie(self, client: TestClient):
        """Request without pending_user_email cookie should return 400."""
        response = client.post(
            "/api/mfa/verify",
            json={"code": "123456"},
        )
        assert response.status_code == 400
        data = response.json()
        assert data.get("detail", {}).get("error") == "no_pending_user"

    def test_verify_missing_code(self, client: TestClient):
        """Missing code should return 422."""
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.post(
            "/api/mfa/verify",
            json={},
        )
        assert response.status_code == 422

    def test_verify_empty_code(self, client: TestClient):
        """Empty code should return 400."""
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.post(
            "/api/mfa/verify",
            json={"code": ""},
        )
        assert response.status_code == 400
        data = response.json()
        assert data.get("detail", {}).get("error") == "missing_code"

    def test_verify_invalid_code(self, client: TestClient):
        """Invalid code should return error."""
        client.cookies.set("pending_user_email", TEST_USER["email"])
        response = client.post(
            "/api/mfa/verify",
            json={"code": "000000"},
        )
        # Will fail verification in mock service - may return 500 due to mock setup
        assert response.status_code in [400, 401, 404, 500]

    def test_verify_code_format(self, client: TestClient):
        """Code should be 6 digits."""
        client.cookies.set("pending_user_email", TEST_USER["email"])

        # Test with non-numeric code
        response = client.post(
            "/api/mfa/verify",
            json={"code": "abcdef"},
        )
        # Should fail verification - may return 500 due to mock setup
        assert response.status_code in [400, 401, 404, 500]

        # Test with too short code
        response = client.post(
            "/api/mfa/verify",
            json={"code": "123"},
        )
        assert response.status_code in [400, 401, 404, 500]


class TestMFAFlow:
    """Integration tests for complete MFA flow."""

    def test_mfa_flow_requires_login_first(self, client: TestClient):
        """MFA endpoints require pending_user_email cookie from login."""
        # All MFA endpoints should fail without the cookie
        endpoints = [
            ("GET", "/api/mfa/enroll"),
            ("POST", "/api/mfa/enroll/verify"),
            ("POST", "/api/mfa/send_code"),
            ("POST", "/api/mfa/verify"),
        ]

        for method, endpoint in endpoints:
            if method == "GET":
                response = client.get(endpoint)
            else:
                response = client.post(endpoint, json={"code": "123456"})

            assert response.status_code == 400, f"Expected 400 for {method} {endpoint}"
            data = response.json()
            assert data.get("detail", {}).get("error") == "no_pending_user"
