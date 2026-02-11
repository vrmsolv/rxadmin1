/**
 * MFA Service
 * ===========
 * Handles all Multi-Factor Authentication API calls with transformation layer
 * 
 * Location: src/features/auth/services/mfaService.ts
 * 
 * ENDPOINTS USED:
 * ---------------
 * POST /mfa/verify         - Verify MFA code during login
 * POST /mfa/send_code      - Request email OTP
 * GET  /mfa/enroll         - Get QR code for TOTP enrollment
 * POST /mfa/enroll/verify  - Complete TOTP enrollment
 * 
 * ARCHITECTURE:
 * -------------
 * - Uses ApiClient for all HTTP calls
 * - Transforms raw API responses into clean domain types
 * - Maintains { success, error } pattern (no thrown errors)
 * - 100% backward compatible with existing backend
 * 
 * MFA FLOW:
 * ---------
 * 1. User logs in with email/password
 * 2. Backend responds: { mfa_required: true, next: "/mfa/verify" }
 * 3. User enters MFA code (TOTP app or email)
 * 4. Call verifyMfa() with code
 * 5. Backend validates and returns JWT token
 * 
 * ENROLLMENT FLOW:
 * ----------------
 * 1. User navigates to security settings
 * 2. Call enrollMfa() to get secret + QR code
 * 3. User scans QR with authenticator app
 * 4. User enters first code from app
 * 5. Call verifyMfaEnrollment() to confirm
 * 6. MFA is now enabled for future logins
 */

import { ApiClient } from './client';

// ===========================
// Backend Response Types
// ===========================

/** Backend data payload for POST /mfa/verify */
interface MfaVerifyData {
  redirect?: string;
  token?: string;
  expires_at?: number; // Session expiry timestamp in milliseconds
}

/** Backend data payload for POST /mfa/send_code - no data payload, just success/message */

/** Backend data payload for GET /mfa/enroll */
interface MfaEnrollData {
  already_enrolled: boolean;
  secret?: string;
  otpauth_url: string;
  qr_base64?: string;
}

/** Backend data payload for POST /mfa/enroll/verify */
interface MfaEnrollVerifyData {
  redirect?: string;
  token?: string;
  expires_at?: number; // Session expiry timestamp in milliseconds
}

// ===========================
// Type Definitions
// ===========================

/**
 * MFA verification request payload
 *
 * Matches BE Pydantic model: CodeIn
 * @see Backend/modules/common/routes/mfa_api_fastapi.py
 */
export interface MfaVerifyRequest {
  code: string; // 6-digit TOTP code or email OTP
}

// ===========================
// Transformed Result Types
// ===========================

/**
 * MFA verification result - Transformed response
 *
 * Used after login when MFA is required
 * Note: token field is deprecated - auth is now via HttpOnly cookie
 */
export interface MfaVerifyResult {
  success: boolean;
  token?: string; // Deprecated - kept for backward compatibility
  expiresAt?: number; // Session expiry timestamp in milliseconds
  message?: string;
  error?: string;
}

/**
 * Email OTP request result - Transformed response
 * 
 * Used when user requests code via email
 */
export interface EmailOtpResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * MFA enrollment result - Transformed response
 * 
 * Contains TOTP secret and QR code URL for setup
 * 
 * @example
 * {
 *   success: true,
 *   secret: "JBSWY3DPEHPK3PXP",
 *   otpauthUrl: "otpauth://totp/MyApp:user@example.com?secret=JBSWY..."
 * }
 */
export interface MfaEnrollResult {
  success: boolean;
  secret?: string;      // Base32-encoded secret for manual entry
  otpauthUrl?: string;  // URL for QR code generation (normalized from otpauth_url)
  error?: string;
}

/**
 * MFA enrollment verification result - Transformed response
 *
 * Returned after verifying first code to complete enrollment
 * Note: token field is deprecated - auth is now via HttpOnly cookie
 */
export interface MfaEnrollVerifyResult {
  success: boolean;
  token?: string; // Deprecated - kept for backward compatibility
  expiresAt?: number; // Session expiry timestamp in milliseconds
  message?: string;
  error?: string;
}

// ===========================
// MFA Service
// ===========================

/**
 * MFA Service
 * 
 * USAGE EXAMPLE (Login with MFA):
 * --------------------------------
 * ```typescript
 * // After login returns requiresMfa:
 * const loginResult = await authService.login(email, password);
 * 
 * if (loginResult.requiresMfa) {
 *   // User enters MFA code
 *   const mfaResult = await mfaService.verifyMfa(code);
 *   
 *   if (mfaResult.success && mfaResult.token) {
 *     localStorage.setItem('token', mfaResult.token);
 *     navigate('/dashboard');
 *   }
 * }
 * ```
 * 
 * USAGE EXAMPLE (Enroll MFA):
 * ----------------------------
 * ```typescript
 * // In settings page:
 * const enrollResult = await mfaService.enrollMfa();
 * 
 * if (enrollResult.success && enrollResult.otpauthUrl) {
 *   // Show QR code to user
 *   showQRCode(enrollResult.otpauthUrl);
 *   
 *   // User scans and enters first code
 *   const verifyResult = await mfaService.verifyMfaEnrollment(userCode);
 *   
 *   if (verifyResult.success) {
 *     alert('MFA enabled successfully!');
 *   }
 * }
 * ```
 */
export const mfaService = {
  /**
   * Verify MFA code during login
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response → MfaVerifyResult with token and normalized error
   * 
   * WHEN TO USE:
   * ------------
   * After login returns requiresMfa, redirect user to MFA page
   * and call this method with their code
   * 
   * AUTH STATE:
   * -----------
   * User has a temporary session (from login), but not a full JWT yet.
   * Backend tracks this via session cookie (credentials: 'include')
   * 
   * @param code - 6-digit code from authenticator app or email
   * @returns MfaVerifyResult with JWT token on success
   * 
   * @example
   * const result = await mfaService.verifyMfa('123456');
   * if (result.success && result.token) {
   *   localStorage.setItem('token', result.token);
   * }
   */
  async verifyMfa(code: string): Promise<MfaVerifyResult> {
    const response = await ApiClient.post<MfaVerifyData>(
      '/mfa/verify',
      { code: code.trim() },
      false // Session-based auth via cookie
    );

    // Transform raw response into clean domain type
    return {
      success: response.success || false,
      token: response.data?.token, // Deprecated
      expiresAt: response.data?.expires_at, // Session expiry timestamp
      message: response.message,
      error: response.error || response.message
    };
  },

  /**
   * Request MFA code via email
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response → EmailOtpResult with normalized message
   * 
   * WHEN TO USE:
   * ------------
   * If user doesn't have authenticator app access, they can request
   * a code via email as backup MFA method
   * 
   * REQUIRES: User must be authenticated (have valid token)
   * 
   * @returns EmailOtpResult confirming email was sent
   * 
   * @example
   * const result = await mfaService.requestEmailOtp();
   * if (result.success) {
   *   alert(result.message || 'Check your email for the code');
   * }
   */
  async requestEmailOtp(): Promise<EmailOtpResult> {
    const response = await ApiClient.post(
      '/mfa/send_code',
      {},
      true // Requires auth token
    );

    return {
      success: response.success || false,
      message: response.message,
      error: response.error
    };
  },

  /**
   * Begin MFA enrollment - returns secret and QR code URL
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response → MfaEnrollResult with normalized otpauthUrl
   * Note: API returns 'otpauth_url', we normalize to 'otpauthUrl'
   * 
   * WHEN TO USE:
   * ------------
   * User wants to enable MFA for their account
   * 
   * FLOW:
   * -----
   * 1. Call this method
   * 2. Display QR code using otpauthUrl
   * 3. User scans with Google Authenticator / Authy / etc.
   * 4. User enters first generated code
   * 5. Call verifyMfaEnrollment() to confirm setup
   * 
   * REQUIRES: User must be authenticated
   * 
   * @returns MfaEnrollResult with secret and QR code URL
   * 
   * @example
   * const result = await mfaService.enrollMfa();
   * if (result.success && result.otpauthUrl) {
   *   // Use local QR generation library
   *   <QRCodeSVG value={result.otpauthUrl} />
   *   
   *   // Or show secret for manual entry
   *   console.log('Secret:', result.secret);
   * }
   */
  async enrollMfa(): Promise<MfaEnrollResult> {
    const response = await ApiClient.get<MfaEnrollData>(
      '/mfa/enroll',
      true // Requires auth token
    );

    // Extract from data object - backend nests the secret/url under 'data'
    return {
      success: response.success || false,
      secret: response.data?.secret,
      otpauthUrl: response.data?.otpauth_url,
      error: response.error
    };
  },

  /**
   * Verify MFA enrollment with first code
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response → MfaEnrollVerifyResult with token and message
   * 
   * WHEN TO USE:
   * ------------
   * After showing QR code, user scans it and enters the first code
   * they see in their authenticator app. This confirms enrollment.
   * 
   * AUTH STATE:
   * -----------
   * Session-based (user is mid-enrollment), not token-based
   * 
   * @param code - First 6-digit code from authenticator app
   * @returns MfaEnrollVerifyResult confirming MFA is now enabled
   * 
   * @example
   * const result = await mfaService.verifyMfaEnrollment('123456');
   * if (result.success && result.token) {
   *   alert('MFA enabled! You will need your authenticator app for future logins.');
   *   localStorage.setItem('token', result.token);
   * }
   */
  async verifyMfaEnrollment(code: string): Promise<MfaEnrollVerifyResult> {
    const response = await ApiClient.post<MfaEnrollVerifyData>(
      '/mfa/enroll/verify',
      { code: code.trim() },
      false // Session-based during enrollment via cookie
    );

    return {
      success: response.success || false,
      token: response.data?.token, // Deprecated
      expiresAt: response.data?.expires_at, // Session expiry timestamp
      message: response.message,
      error: response.error
    };
  },
};