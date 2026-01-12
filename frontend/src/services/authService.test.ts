/**
 * Authentication Service Tests
 *
 * Tests for:
 * - login() - User authentication
 * - register() - User registration
 * - getCurrentUser() - Get authenticated user info
 * - requestPasswordReset() - Request password reset email
 * - resetPassword() - Reset password with token
 * - logout() - Clear auth state
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authService } from './authService';
import { ApiClient } from './client';

// Mock the ApiClient module
vi.mock('./client', () => ({
  ApiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
  // Export User type for imports
  User: {},
}));

describe('authService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('login', () => {
    it('should return success with token on valid credentials', async () => {
      const mockResponse = {
        success: true,
        token: 'jwt-token-123',
        mfa_required: false,
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.login('user@example.com', 'password123');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/login',
        { email: 'user@example.com', password: 'password123' },
        false
      );
      expect(result.success).toBe(true);
      expect(result.token).toBe('jwt-token-123');
      expect(result.requiresMfa).toBe(false);
    });

    it('should return requiresMfa when MFA is required', async () => {
      const mockResponse = {
        success: true,
        mfa_required: true,
        next: '/mfa',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.login('user@example.com', 'password123');

      expect(result.success).toBe(true);
      expect(result.requiresMfa).toBe(true);
      expect(result.mfaRedirect).toBe('/mfa');
    });

    it('should return requiresMfaEnrollment when enrollment is needed', async () => {
      const mockResponse = {
        success: true,
        mfa_required: true,
        next: '/mfa/enroll',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.login('user@example.com', 'password123');

      expect(result.success).toBe(true);
      expect(result.requiresMfaEnrollment).toBe(true);
      expect(result.mfaRedirect).toBe('/mfa/enroll');
    });

    it('should return error on invalid credentials', async () => {
      const mockResponse = {
        success: false,
        error: 'Invalid credentials',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.login('user@example.com', 'wrongpassword');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid credentials');
    });

    it('should trim email before sending', async () => {
      vi.mocked(ApiClient.post).mockResolvedValue({ success: true });

      await authService.login('  user@example.com  ', 'password123');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/login',
        { email: 'user@example.com', password: 'password123' },
        false
      );
    });
  });

  describe('register', () => {
    it('should return success on valid registration', async () => {
      const mockResponse = {
        success: true,
        message: 'User registered successfully',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.register({
        email: 'newuser@example.com',
        client_id: 'CLIENT-001',
        password: 'securepassword123',
      });

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/register',
        {
          email: 'newuser@example.com',
          client_id: 'CLIENT-001',
          password: 'securepassword123',
        },
        false
      );
      expect(result.success).toBe(true);
      expect(result.message).toBe('User registered successfully');
    });

    it('should return error on registration failure', async () => {
      const mockResponse = {
        success: false,
        error: 'user_already_exists',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.register({
        email: 'existing@example.com',
        client_id: 'CLIENT-001',
        password: 'password123',
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('user_already_exists');
    });

    it('should trim email and client_id', async () => {
      vi.mocked(ApiClient.post).mockResolvedValue({ success: true });

      await authService.register({
        email: '  user@example.com  ',
        client_id: '  CLIENT-001  ',
        password: 'password123',
      });

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/register',
        {
          email: 'user@example.com',
          client_id: 'CLIENT-001',
          password: 'password123',
        },
        false
      );
    });
  });

  describe('getCurrentUser', () => {
    it('should return user info on success', async () => {
      const mockResponse = {
        success: true,
        email: 'user@example.com',
        client_id: 'CLIENT-001',
        role: 'technician',
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await authService.getCurrentUser();

      expect(ApiClient.get).toHaveBeenCalledWith('/me', true);
      expect(result.success).toBe(true);
      expect(result.user).toEqual({
        email: 'user@example.com',
        client_id: 'CLIENT-001',
        role: 'technician',
        facility_id: undefined,
        manager_facilities: undefined,
        assigned_technician: undefined,
      });
    });

    it('should return error when not authenticated', async () => {
      const mockResponse = {
        success: false,
        error: 'Unauthorized',
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await authService.getCurrentUser();

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unauthorized');
    });

    it('should handle response without email', async () => {
      const mockResponse = {
        success: false,
        error: 'User not found',
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await authService.getCurrentUser();

      expect(result.user).toBeUndefined();
    });
  });

  describe('requestPasswordReset', () => {
    it('should return success when email is found', async () => {
      const mockResponse = {
        success: true,
        emailFound: true,
        message: 'Reset link sent.',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.requestPasswordReset('user@example.com');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/auth/forgot-password',
        { email: 'user@example.com' },
        false
      );
      expect(result.success).toBe(true);
      expect(result.emailFound).toBe(true);
      expect(result.message).toBe('Reset link sent.');
    });

    it('should return emailFound false when email not found', async () => {
      const mockResponse = {
        success: false,
        emailFound: false,
        message: 'Email not found.',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.requestPasswordReset('unknown@example.com');

      expect(result.success).toBe(false);
      expect(result.emailFound).toBe(false);
    });

    it('should trim email before sending', async () => {
      vi.mocked(ApiClient.post).mockResolvedValue({ success: true });

      await authService.requestPasswordReset('  user@example.com  ');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/auth/forgot-password',
        { email: 'user@example.com' },
        false
      );
    });
  });

  describe('resetPassword', () => {
    it('should return success on valid token and password', async () => {
      const mockResponse = {
        success: true,
        message: 'Password updated.',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.resetPassword('valid-token', 'newpassword123');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/auth/reset-password',
        { token: 'valid-token', password: 'newpassword123' },
        false
      );
      expect(result.success).toBe(true);
      expect(result.message).toBe('Password updated.');
    });

    it('should return error on invalid token', async () => {
      const mockResponse = {
        success: false,
        message: 'Invalid or expired token.',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await authService.resetPassword('invalid-token', 'newpassword123');

      expect(result.success).toBe(false);
      expect(result.message).toBe('Invalid or expired token.');
    });

    it('should trim token before sending', async () => {
      vi.mocked(ApiClient.post).mockResolvedValue({ success: true });

      await authService.resetPassword('  valid-token  ', 'newpassword123');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/auth/reset-password',
        { token: 'valid-token', password: 'newpassword123' },
        false
      );
    });
  });

  describe('logout', () => {
    it('should clear token from localStorage', () => {
      localStorage.setItem('token', 'jwt-token-123');
      localStorage.setItem('pendingToken', 'pending-token');

      authService.logout();

      expect(localStorage.getItem('token')).toBeNull();
      expect(localStorage.getItem('pendingToken')).toBeNull();
    });

    it('should not throw if localStorage is empty', () => {
      expect(() => authService.logout()).not.toThrow();
    });
  });
});
