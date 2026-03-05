/**
 * MFA Service Tests
 *
 * Tests for:
 * - verifyMfa() - Verify MFA code during login
 * - requestEmailOtp() - Request email OTP
 * - enrollMfa() - Start MFA enrollment
 * - verifyMfaEnrollment() - Complete enrollment
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mfaService } from './mfaService';
import { ApiClient } from './client';

// Mock the ApiClient module
vi.mock('./client', () => ({
  ApiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe('mfaService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('verifyMfa', () => {
    it('should return success with token on valid code', async () => {
      const mockResponse = {
        success: true,
        token: 'jwt-token-after-mfa',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.verifyMfa('123456');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/mfa/verify',
        { code: '123456' },
        false
      );
      expect(result.success).toBe(true);
      expect(result.token).toBe('jwt-token-after-mfa');
    });

    it('should return error on invalid code', async () => {
      const mockResponse = {
        success: false,
        error: 'Invalid code',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.verifyMfa('000000');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid code');
    });

    it('should trim code before sending', async () => {
      vi.mocked(ApiClient.post).mockResolvedValue({ success: true });

      await mfaService.verifyMfa('  123456  ');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/mfa/verify',
        { code: '123456' },
        false
      );
    });

    it('should handle message as error fallback', async () => {
      const mockResponse = {
        success: false,
        message: 'Code expired',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.verifyMfa('123456');

      expect(result.error).toBe('Code expired');
    });
  });

  describe('requestEmailOtp', () => {
    it('should return success when email is sent', async () => {
      const mockResponse = {
        success: true,
        message: 'Verification code sent to your email.',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.requestEmailOtp();

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/mfa/send_code',
        {},
        true
      );
      expect(result.success).toBe(true);
      expect(result.message).toBe('Verification code sent to your email.');
    });

    it('should return error on failure', async () => {
      const mockResponse = {
        success: false,
        error: 'Rate limited. Try again later.',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.requestEmailOtp();

      expect(result.success).toBe(false);
      expect(result.error).toBe('Rate limited. Try again later.');
    });
  });

  describe('enrollMfa', () => {
    it('should return secret and otpauth URL on success', async () => {
      const mockResponse = {
        success: true,
        data: {
          secret: 'JBSWY3DPEHPK3PXP',
          otpauth_url: 'otpauth://totp/MyApp:user@example.com?secret=JBSWY3DPEHPK3PXP',
        },
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await mfaService.enrollMfa();

      expect(ApiClient.get).toHaveBeenCalledWith('/mfa/enroll', true);
      expect(result.success).toBe(true);
      expect(result.secret).toBe('JBSWY3DPEHPK3PXP');
      expect(result.otpauthUrl).toBe('otpauth://totp/MyApp:user@example.com?secret=JBSWY3DPEHPK3PXP');
    });

    it('should handle response without nested data object', async () => {
      const mockResponse = {
        success: true,
        secret: 'JBSWY3DPEHPK3PXP',
        otpauth_url: 'otpauth://totp/MyApp:user@example.com?secret=JBSWY3DPEHPK3PXP',
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await mfaService.enrollMfa();

      expect(result.success).toBe(true);
      expect(result.secret).toBe('JBSWY3DPEHPK3PXP');
      expect(result.otpauthUrl).toBe('otpauth://totp/MyApp:user@example.com?secret=JBSWY3DPEHPK3PXP');
    });

    it('should return error on failure', async () => {
      const mockResponse = {
        success: false,
        error: 'User not found',
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await mfaService.enrollMfa();

      expect(result.success).toBe(false);
      expect(result.error).toBe('User not found');
    });
  });

  describe('verifyMfaEnrollment', () => {
    it('should return success with token on valid code', async () => {
      const mockResponse = {
        success: true,
        token: 'jwt-token-after-enrollment',
        message: 'MFA enabled successfully',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.verifyMfaEnrollment('123456');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/mfa/enroll/verify',
        { code: '123456' },
        false
      );
      expect(result.success).toBe(true);
      expect(result.token).toBe('jwt-token-after-enrollment');
      expect(result.message).toBe('MFA enabled successfully');
    });

    it('should return error on invalid code', async () => {
      const mockResponse = {
        success: false,
        error: 'Invalid verification code',
      };
      vi.mocked(ApiClient.post).mockResolvedValue(mockResponse);

      const result = await mfaService.verifyMfaEnrollment('000000');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid verification code');
    });

    it('should trim code before sending', async () => {
      vi.mocked(ApiClient.post).mockResolvedValue({ success: true });

      await mfaService.verifyMfaEnrollment('  654321  ');

      expect(ApiClient.post).toHaveBeenCalledWith(
        '/mfa/enroll/verify',
        { code: '654321' },
        false
      );
    });
  });
});
