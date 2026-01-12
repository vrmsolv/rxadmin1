/**
 * Authentication Service
 * ======================
 * Handles all authentication-related API calls with transformation layer
 * 
 * Location: src/features/auth/services/authService.ts
 * 
 * ENDPOINTS USED:
 * ---------------
 * POST /login                    - Authenticate user
 * POST /register                 - Register new user
 * GET  /me                       - Get current user info
 * POST /auth/forgot-password     - Request password reset email
 * POST /auth/reset-password      - Reset password with token
 * 
 * ARCHITECTURE:
 * -------------
 * - Uses ApiClient for all HTTP calls
 * - Transforms raw API responses into clean domain types
 * - Maintains { success, error } pattern (no thrown errors)
 * - 100% backward compatible with existing backend
 * 
 * TEAM NOTES:
 * -----------
 * - All methods return transformed result types for consistent error handling
 * - Login/password reset don't require auth (includeAuth = false)
 * - Tokens are managed by AuthContext, not this service
 * - logout() only clears localStorage, doesn't call backend
 */

import { ApiClient, User } from './client';

// ===========================
// Backend Response Types
// ===========================

/** Backend response for POST /login */
interface LoginApiResponse {
  success: boolean;
  token?: string;
  mfa_required?: boolean;
  next?: string;
  error?: string;
  message?: string;
}

/** Backend response for POST /register */
interface RegisterApiResponse {
  success: boolean;
  message?: string;
  error?: string;
}

/** Backend response for POST /auth/forgot-password */
interface ForgotPasswordApiResponse {
  success: boolean;
  message?: string;
  emailFound?: boolean;
  found?: boolean;
  error?: string;
}

/** Backend response for POST /auth/reset-password */
interface ResetPasswordApiResponse {
  success: boolean;
  message?: string;
  error?: string;
}

// ===========================
// Type Definitions
// ===========================

/**
 * Login request payload
 *
 * Matches BE Pydantic model: LoginIn
 * @see Backend/modules/common/routes/auth_api_fastapi.py
 */
export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Register new user request
 *
 * Matches BE Pydantic model: RegisterIn
 * Note: BE accepts client_id as int or string, FE sends string
 * @see Backend/modules/common/routes/auth_api_fastapi.py
 */
export interface RegisterRequest {
  email: string;
  client_id: string;
  password: string;
}

/**
 * Password reset request payload
 *
 * Matches BE Pydantic model: ForgotPasswordIn
 * @see Backend/modules/common/routes/auth_api_fastapi.py
 */
export interface PasswordResetRequest {
  email: string;
}

/**
 * Password reset confirmation payload
 *
 * Matches BE Pydantic model: ResetPasswordIn
 * @see Backend/modules/common/routes/auth_api_fastapi.py
 */
export interface PasswordResetConfirm {
  token: string;
  password: string;
}

// ===========================
// Transformed Result Types
// ===========================

/**
 * Login result - Transformed response
 * 
 * POSSIBLE SCENARIOS:
 * -------------------
 * 1. Success: { success: true, token: "jwt..." }
 * 2. MFA Enrollment: { success: false, requiresMfaEnrollment: true, mfaRedirect: "/mfa/enroll" }
 * 3. MFA Verification: { success: false, requiresMfa: true }
 * 4. Invalid Credentials: { success: false, error: "Invalid email or password" }
 */
export interface LoginResult {
  success: boolean;
  token?: string;
  requiresMfa?: boolean;
  requiresMfaEnrollment?: boolean;
  mfaRedirect?: string;
  error?: string;
}

/**
 * Register result - Transformed response
 */
export interface RegisterResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Current user result - Transformed response
 */
export interface CurrentUserResult {
  success: boolean;
  user?: User;
  error?: string;
}

/**
 * Password reset request result - Transformed response
 */
export interface PasswordResetRequestResult {
  success: boolean;
  message?: string;
  emailFound?: boolean;
  error?: string;
}

/**
 * Password reset confirm result - Transformed response
 */
export interface PasswordResetConfirmResult {
  success: boolean;
  message?: string;
  error?: string;
}

// ===========================
// Auth Service
// ===========================

/**
 * Authentication Service
 * 
 * USAGE EXAMPLE:
 * --------------
 * ```typescript
 * // In a React component or context:
 * import { authService } from './authService';
 * 
 * const handleLogin = async (email, password) => {
 *   const result = await authService.login(email, password);
 *   
 *   if (result.success && result.token) {
 *     localStorage.setItem('token', result.token);
 *     navigate('/dashboard');
 *   } else if (result.requiresMfaEnrollment) {
 *     navigate('/mfa/enroll');
 *   } else if (result.requiresMfa) {
 *     navigate('/mfa');
 *   } else {
 *     setError(result.error);
 *   }
 * };
 * ```
 */
export const authService = {
  /**
   * Authenticate user with email and password
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response â†' LoginResult with clear boolean flags
   * 
   * @param email - User's email address (will be trimmed)
   * @param password - User's password
   * @returns LoginResult with success/token/mfa flags
   * 
   * @example
   * const result = await authService.login('user@example.com', 'password123');
   * if (result.success && result.token) {
   *   console.log('Logged in!', result.token);
   * } else if (result.requiresMfaEnrollment) {
   *   console.log('Redirect to:', result.mfaRedirect);
   * }
   */
  async login(email: string, password: string): Promise<LoginResult> {
    const response = await ApiClient.post<LoginApiResponse>(
      '/login',
      {
        email: email.trim(),
        password
      },
      false // Don't include auth header (not logged in yet)
    );

    // Transform raw response into clean domain type
    return {
      success: response.success || false,
      token: response.token,
      requiresMfa: response.mfa_required || false,
      requiresMfaEnrollment: response.next === '/mfa/enroll',
      mfaRedirect: response.next,
      error: response.error || response.message
    };
  },

  /**
   * Register new user
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response â†' RegisterResult with normalized message/error
   * 
   * @param data - Registration data (email, client_id, password)
   * @returns RegisterResult with success/message
   * 
   * @example
   * const result = await authService.register({
   *   email: 'user@example.com',
   *   client_id: 'CLIENT-001',
   *   password: 'password123'
   * });
   * if (result.success) {
   *   console.log('Registered:', result.message);
   * }
   */
  async register(data: RegisterRequest): Promise<RegisterResult> {
    const response = await ApiClient.post<RegisterApiResponse>(
      '/register',
      {
        email: data.email.trim(),
        client_id: data.client_id.trim(),
        password: data.password,
      },
      false
    );

    return {
      success: response.success || false,
      message: response.message,
      error: response.error
    };
  },

  /**
   * Get current authenticated user's information
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response â†' CurrentUserResult with User object
   * 
   * USAGE:
   * ------
   * Called by AuthContext on app load to restore user session
   * Also called after login to get full user details
   * 
   * REQUIRES: Valid JWT token in localStorage
   * 
   * @returns CurrentUserResult with User object
   * 
   * @example
   * const result = await authService.getCurrentUser();
   * if (result.success && result.user) {
   *   console.log('User role:', result.user.role);
   * }
   */
  async getCurrentUser(): Promise<CurrentUserResult> {
    // /me endpoint returns user fields directly in response body
    // Type cast needed since ApiResponse doesn't include user fields
    const response = await ApiClient.get<User>('/me', true) as unknown as {
      success: boolean;
      email?: string;
      client_id?: string;
      role?: 'admin' | 'director' | 'manager' | 'technician';
      facility_id?: string;
      manager_facilities?: string[];
      assigned_technician?: string;
      error?: string;
    };

    // Extract user fields directly from response (not response.data)
    // ApiClient spreads API response fields into the result object
    const user: User | undefined = response.email ? {
      email: response.email,
      client_id: response.client_id!,
      role: response.role!,
      facility_id: response.facility_id,
      manager_facilities: response.manager_facilities,
      assigned_technician: response.assigned_technician
    } : undefined;

    return {
      success: response.success !== false,
      user: user,
      error: response.error
    };
  },

  /**
   * Request password reset email
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response â†' PasswordResetRequestResult with normalized fields
   * 
   * FLOW:
   * -----
   * 1. User clicks "Forgot Password"
   * 2. Enters email and submits
   * 3. Backend sends reset email with token
   * 4. User clicks link in email â†' goes to reset form
   * 5. Reset form submits token + new password via resetPassword()
   * 
   * @param email - User's email address
   * @returns PasswordResetRequestResult with success/message
   * 
   * @example
   * const result = await authService.requestPasswordReset('user@example.com');
   * if (result.success) {
   *   console.log(result.message);
   * } else if (result.emailFound === false) {
   *   console.log('Email not found in system');
   * }
   */
  async requestPasswordReset(email: string): Promise<PasswordResetRequestResult> {
    const response = await ApiClient.post<ForgotPasswordApiResponse>(
      '/auth/forgot-password',
      { email: email.trim() },
      false // No auth required
    );

    return {
      success: response.success || false,
      message: response.message,
      emailFound: response.emailFound ?? response.found, // Support both old and new formats
      error: response.error
    };
  },

  /**
   * Reset password with token from email
   * 
   * TRANSFORMATION:
   * ---------------
   * Raw API response â†' PasswordResetConfirmResult with normalized message
   * 
   * @param token - Reset token from email link
   * @param password - New password
   * @returns PasswordResetConfirmResult with success/error
   * 
   * @example
   * // Token comes from URL: /reset-password?token=abc123
   * const result = await authService.resetPassword(token, 'newPassword123');
   * if (result.success) {
   *   console.log(result.message);
   *   navigate('/login');
   * }
   */
  async resetPassword(token: string, password: string): Promise<PasswordResetConfirmResult> {
    const response = await ApiClient.post<ResetPasswordApiResponse>(
      '/auth/reset-password',
      {
        token: token.trim(),
        password
      },
      false // No auth required
    );

    return {
      success: response.success || false,
      message: response.message,
      error: response.error
    };
  },

  /**
   * Logout - clears local authentication state
   * 
   * TEAM NOTE:
   * ----------
   * This does NOT call a backend endpoint. It only clears localStorage.
   * Your backend uses JWT tokens (stateless), so no server-side logout needed.
   * 
   * If you later add session management, you'd call:
   * ApiClient.post('/logout')
   * 
   * USAGE:
   * ------
   * Called by AuthContext when:
   * - User clicks logout button
   * - 401 Unauthorized detected (session expired)
   * - Manual logout needed
   */
  logout(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('pendingToken'); // Token stored during MFA flow
  },
};