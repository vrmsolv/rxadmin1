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

/** Backend data payload for POST /login */
interface LoginData {
  token?: string;
  mfa_required?: boolean;
  next?: string;
  expires_at?: number; // Session expiry timestamp in milliseconds (when no MFA)
  password_expired?: boolean; // Password has expired and must be changed
  reset_token?: string; // Token for changing expired password
  password_warning?: string; // Warning message if password expiring soon
}

/** Backend data payload for POST /register - no specific data fields, just success/message */

/** Backend data payload for POST /auth/forgot-password */
interface ForgotPasswordData {
  emailFound?: boolean;
  found?: boolean;
  retry_after_seconds?: number;
}

/** Backend data payload for POST /auth/reset-password - no specific data fields */

/** Backend data payload for POST /auth/refresh */
interface RefreshTokenData {
  token?: string;
  expires_at?: number; // Session expiry timestamp in milliseconds
}

/** Backend data payload for GET /me */
interface MeData {
  email: string;
  client_id: string;
  role: string; // Role from database - not hardcoded
  facility_id?: string;
  manager_facilities?: string[];
  assigned_technician?: string;
  expires_at?: number;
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

/**
 * Change password request payload
 *
 * Matches BE Pydantic model: ChangePasswordIn
 * @see Backend/modules/common/routes/auth_api_fastapi.py
 *
 * Two modes:
 * 1. Normal change: currentPassword + newPassword (logged-in user)
 * 2. Expired password: resetToken + newPassword (from password_expired response)
 */
export interface ChangePasswordRequest {
  currentPassword?: string; // Required for normal change (logged-in user)
  newPassword: string;
  resetToken?: string; // Required for expired password change
}

// ===========================
// OAuth2 / SSO Types
// ===========================

/** OAuth2 provider info returned from GET /auth/oauth2/providers */
export interface OAuthProviderData {
  provider_id: string;
  display_name: string;
}

/** Result from getOAuthProviders() */
export interface OAuthProvidersResult {
  success: boolean;
  providers: OAuthProviderData[];
  error?: string;
}

// ===========================
// Transformed Result Types
// ===========================

/**
 * Login result - Transformed response
 *
 * POSSIBLE SCENARIOS:
 * -------------------
 * 1. Success (no MFA): { success: true, expiresAt: 1234567890000 }
 * 2. MFA Enrollment: { success: false, requiresMfaEnrollment: true, mfaRedirect: "/mfa/enroll" }
 * 3. MFA Verification: { success: false, requiresMfa: true }
 * 4. Invalid Credentials: { success: false, error: "Invalid email or password" }
 * 5. Password Expired: { success: false, passwordExpired: true, resetToken: "abc123" }
 * 6. Password Expiring Soon: { success: true, passwordWarning: "Your password expires in 7 days" }
 *
 * Note: token field is deprecated - auth is now via HttpOnly cookie
 */
export interface LoginResult {
  success: boolean;
  token?: string; // Deprecated - kept for backward compatibility
  expiresAt?: number; // Session expiry timestamp in milliseconds
  requiresMfa?: boolean;
  requiresMfaEnrollment?: boolean;
  mfaRedirect?: string;
  passwordExpired?: boolean; // Password has expired - user must change it
  resetToken?: string; // Token for changing expired password
  passwordWarning?: string; // Warning message if password expiring soon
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
  expiresAt?: number; // Session expiry timestamp in milliseconds (for restoring expiry warning after page refresh)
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
  retryAfterSeconds?: number;
}

/**
 * Password reset confirm result - Transformed response
 */
export interface PasswordResetConfirmResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Change password result - Transformed response
 */
export interface ChangePasswordResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Token refresh result - Transformed response
 *
 * Note: token field is deprecated - auth is now via HttpOnly cookie
 */
export interface RefreshTokenResult {
  success: boolean;
  token?: string; // Deprecated - kept for backward compatibility
  expiresAt?: number; // Session expiry timestamp in milliseconds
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
    const response = await ApiClient.post<LoginData>(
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
      token: response.data?.token, // Deprecated - kept for backward compatibility
      expiresAt: response.data?.expires_at, // Session expiry (only present when no MFA)
      requiresMfa: response.data?.mfa_required || false,
      requiresMfaEnrollment: response.data?.next === '/mfa/enroll',
      mfaRedirect: response.data?.next,
      passwordExpired: response.data?.password_expired,
      resetToken: response.data?.reset_token,
      passwordWarning: response.data?.password_warning,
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
    const response = await ApiClient.post(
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
    const response = await ApiClient.get<MeData>('/me', true);

    // Extract user from response.data
    const user: User | undefined = response.data?.email ? {
      email: response.data.email,
      client_id: response.data.client_id,
      role: response.data.role,
      facility_id: response.data.facility_id,
      manager_facilities: response.data.manager_facilities,
      assigned_technician: response.data.assigned_technician
    } : undefined;

    return {
      success: response.success !== false,
      user: user,
      expiresAt: response.data?.expires_at,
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
    const response = await ApiClient.post<ForgotPasswordData>(
      '/auth/forgot-password',
      { email: email.trim() },
      false // No auth required
    );

    return {
      success: response.success || false,
      message: response.message,
      emailFound: response.data?.emailFound ?? response.data?.found,
      error: response.error,
      retryAfterSeconds: response.data?.retry_after_seconds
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
    const response = await ApiClient.post(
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
   * Change password - for authenticated users or users with expired passwords
   *
   * TRANSFORMATION:
   * ---------------
   * Raw API response → ChangePasswordResult with normalized message
   *
   * TWO MODES:
   * ----------
   * 1. Normal change (logged-in user): currentPassword + newPassword
   * 2. Expired password: resetToken + newPassword
   *
   * @param data - Change password data
   * @returns ChangePasswordResult with success/error
   *
   * @example
   * // Normal change (logged-in user)
   * const result = await authService.changePassword({
   *   currentPassword: 'oldPassword',
   *   newPassword: 'newPassword123'
   * });
   *
   * // Expired password change
   * const result = await authService.changePassword({
   *   resetToken: 'token-from-login',
   *   newPassword: 'newPassword123'
   * });
   */
  async changePassword(data: ChangePasswordRequest): Promise<ChangePasswordResult> {
    const response = await ApiClient.post(
      '/auth/change-password',
      {
        current_password: data.currentPassword,
        new_password: data.newPassword,
        reset_token: data.resetToken,
      },
      !data.resetToken // Include auth only for normal change (not expired password)
    );

    return {
      success: response.success || false,
      message: response.message,
      error: response.error
    };
  },

  /**
   * Refresh JWT token before it expires
   *
   * TRANSFORMATION:
   * ---------------
   * Raw API response → RefreshTokenResult with new token
   *
   * USAGE:
   * ------
   * Called by AuthContext when:
   * - User clicks "Extend Session" in expiry warning modal
   * - Optionally: Auto-refresh when token is near expiry
   *
   * REQUIRES: Valid (non-expired) JWT token
   *
   * @returns RefreshTokenResult with new token
   *
   * @example
   * const result = await authService.refreshToken();
   * if (result.success && result.token) {
   *   localStorage.setItem('token', result.token);
   * }
   */
  async refreshToken(): Promise<RefreshTokenResult> {
    const response = await ApiClient.post<RefreshTokenData>(
      '/auth/refresh',
      {},
      true // Requires auth (via cookie)
    );

    return {
      success: response.success || false,
      token: response.data?.token, // Deprecated - kept for backward compatibility
      expiresAt: response.data?.expires_at, // New session expiry timestamp
      error: response.error
    };
  },

  /**
   * Logout - clears authentication cookie via backend
   *
   * TEAM NOTE:
   * ----------
   * This calls the backend /logout endpoint which clears the HttpOnly cookie.
   * Since the cookie is HttpOnly, JavaScript cannot clear it directly.
   *
   * USAGE:
   * ------
   * Called by AuthContext when:
   * - User clicks logout button
   * - 401 Unauthorized detected (session expired)
   * - Manual logout needed
   *
   * @returns Promise that resolves when logout is complete
   */
  async logout(): Promise<void> {
    try {
      // Call backend to clear the HttpOnly cookie
      await ApiClient.post('/logout', {}, false);
    } catch {
      // Ignore errors - we want logout to succeed even if API fails
    }
    // Also clear any localStorage items from previous implementation
    localStorage.removeItem('token');
    localStorage.removeItem('pendingToken');
  },

  // ===========================
  // OAuth2 / SSO Methods
  // ===========================

  /**
   * Fetch available OAuth2/OIDC providers for the login page.
   *
   * Called on the Login page mount to decide which "Sign in with ..."
   * buttons to render.  No authentication required.
   *
   * @param clientCode - Optional client code to filter providers by hospital
   * @returns List of available providers with display info
   */
  async getOAuthProviders(clientCode?: string): Promise<OAuthProvidersResult> {
    try {
      const params = clientCode
        ? `?client_code=${encodeURIComponent(clientCode)}`
        : '';
      const response = await ApiClient.get<OAuthProviderData[]>(
        `/auth/oauth2/providers${params}`,
        false, // No auth required
      );
      return {
        success: true,
        providers: response.data || [],
      };
    } catch {
      // Silently fail — login page still works without OAuth buttons
      return { success: false, providers: [] };
    }
  },
};