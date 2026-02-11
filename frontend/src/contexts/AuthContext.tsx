/**
 * Authentication Context
 * Manages authentication state and provides auth utilities
 *
 * Location: src/contexts/AuthContext.tsx
 *
 * ============================================================================
 * AUTHENTICATION METHOD
 * ============================================================================
 * Auth is handled via HttpOnly cookies (not Authorization headers).
 * - Backend sets "token" cookie on login/MFA completion
 * - Browser automatically sends cookie with each request
 * - Frontend cannot read the token (XSS protection)
 * - Session expiry (expiresAt) is tracked separately for UI warnings
 *
 * ============================================================================
 * STATE MANAGEMENT
 * ============================================================================
 * Uses useReducer for atomic state updates to prevent race conditions.
 * This ensures all related auth state (user, flags) update together.
 *
 * ============================================================================
 * AUTHENTICATION FLOW
 * ============================================================================
 * 1. User logs in → MFA required → isMfaPending = true
 * 2. User completes MFA → cookie set by backend → expiresAt returned
 * 3. isAuthenticated = true → user data fetched from /me
 * 4. Cookie expires or 401 → logout → redirect to login
 *
 * ============================================================================
 * 401 UNAUTHORIZED HANDLING (Dual Layer)
 * ============================================================================
 * Layer 1: ApiClient detects 401 → emits 'auth:unauthorized' event
 * Layer 2: authFetch also checks 401 as backup safety net
 * Both trigger logout, but safeguards prevent double-logout
 *
 * ============================================================================
 * HELPER FUNCTIONS (For Team)
 * ============================================================================
 * Instead of exposing raw dispatch(), we provide simple functions:
 * - setAuthenticated(expiresAt) - Complete authentication after login/MFA
 * - setMfaPending() - Set MFA pending state
 * - logout() - Clear all auth state (calls backend to clear cookie)
 *
 * These hide useReducer complexity from the team.
 * ============================================================================
 */

import React, { createContext, useContext, useReducer, useEffect, useCallback, useRef, useState } from 'react';
import { authService } from '../services/authService';
import type { User } from '../services/client';
import { SessionExpiryWarning } from '../components/common/SessionExpiryWarning';
import { IdleTimeoutWarning } from '../components/common/IdleTimeoutWarning';
import { useIdleTimeout } from '../hooks/useIdleTimeout';

// ===== TYPE DEFINITIONS =====
// Note: User type imported from services/client.ts (single source of truth)
export type { User };

interface AuthState {
  isAuthenticated: boolean;
  isMfaPending: boolean;
  user: User | null;
  userRole: string | null;
  loading: boolean;
}

interface AuthContextType extends AuthState {
  /** @deprecated Use setAuthenticated instead */
  login: (expiresAt?: number) => void;
  /** @deprecated Use setAuthenticated instead */
  setToken: (expiresAt?: number) => void;
  setAuthenticated: (expiresAt?: number) => void;
  setMfaPending: () => void;
  /** @deprecated No longer needed */
  setPendingToken: (token: string) => void;
  logout: () => void;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
  refreshSession: () => Promise<boolean>;
  sessionExpiresAt: number | null;
}

// Session expiry warning threshold (5 minutes in seconds)
const SESSION_WARNING_THRESHOLD_SECONDS = 5 * 60;

// ===== STATE REDUCER =====

/**
 * Auth State Actions
 *
 * Available actions and their effects:
 *
 * 1. SET_LOADING
 *    - Shows/hides loading spinner
 *    - Payload: boolean
 *    - Use: During initial auth restore or async operations
 *
 * 2. SET_AUTHENTICATED
 *    - Full login complete (user passed MFA, cookie set by backend)
 *    - Payload: { user, role } (token is now in HttpOnly cookie)
 *    - Effects:
 *      • Sets isAuthenticated = true
 *      • Clears isMfaPending
 *      • Stores user data
 *      • Sets loading = false
 *
 * 3. SET_MFA_PENDING
 *    - User logged in, waiting for MFA verification
 *    - No payload (cookie manages pending state)
 *    - Effects:
 *      • Sets isMfaPending = true
 *      • Sets isAuthenticated = false
 *      • Clears user data
 *
 * 4. SET_USER
 *    - Updates user data after API fetch
 *    - Payload: { user, role }
 *    - Use: After successful /core-api/v1/me call
 *
 * 5. LOGOUT
 *    - Clears all authentication state
 *    - No payload
 *    - Effects: Resets to initial state (except loading = false)
 *
 * Example Usage (internal only, team uses helper functions):
 *   dispatch({ type: 'SET_AUTHENTICATED', payload: { user, role }});
 *   dispatch({ type: 'LOGOUT' });
 */
type AuthAction =
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_AUTHENTICATED'; payload: { user: User | null; role: string | null } }
  | { type: 'SET_MFA_PENDING' }
  | { type: 'SET_USER'; payload: { user: User; role: string } }
  | { type: 'LOGOUT' };

const initialState: AuthState = {
  isAuthenticated: false,
  isMfaPending: false,
  user: null,
  userRole: null,
  loading: true,
};

function authReducer(state: AuthState, action: AuthAction): AuthState {
  switch (action.type) {
    case 'SET_LOADING':
      return { ...state, loading: action.payload };

    case 'SET_AUTHENTICATED':
      return {
        ...state,
        isAuthenticated: true,
        isMfaPending: false,
        // Preserve existing user if payload.user is null (restoreAuth case)
        user: action.payload.user ?? state.user,
        userRole: action.payload.role ?? state.userRole,
        loading: false,
      };

    case 'SET_MFA_PENDING':
      return {
        ...state,
        isAuthenticated: false,
        isMfaPending: true,
        user: null,
        userRole: null,
        loading: false,
      };

    case 'SET_USER':
      return {
        ...state,
        user: action.payload.user,
        userRole: action.payload.role,
      };

    case 'LOGOUT':
      return {
        ...initialState,
        loading: false,
      };

    default:
      return state;
  }
}

// ===== CONTEXT =====
// Note: parseJwt function removed - JWT token is now stored in HttpOnly cookie
// and cannot be read by JavaScript. Session expiry is tracked via expiresAt
// returned from login/MFA/refresh endpoints.

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(authReducer, initialState);

  // Session expiry warning state
  const [showExpiryWarning, setShowExpiryWarning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isExtending, setIsExtending] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);

  /**
   * Singleton flag to prevent double-logout
   * Uses ref instead of state to avoid re-renders
   * Industry standard: Use refs for flags that don't affect UI
   */
  const isLoggingOut = useRef(false);

  /**
   * HELPER FUNCTION: Logout
   * Hides dispatch complexity from team
   *
   * Handles:
   * - Calling backend to clear HttpOnly cookie
   * - Clearing legacy localStorage items
   * - Resetting auth state
   * - Preventing duplicate logout calls
   * - Clearing session expiry warning state
   */
  const logout = useCallback(() => {
    // Prevent double-logout
    if (isLoggingOut.current) {
      return;
    }

    isLoggingOut.current = true;

    // Clear session expiry state immediately (UI feedback)
    setShowExpiryWarning(false);
    setSessionExpiresAt(null);
    setRemainingSeconds(0);

    // Reset state immediately
    dispatch({ type: 'LOGOUT' });

    // Call backend to clear HttpOnly cookie (async, fire-and-forget)
    // authService.logout() also clears legacy localStorage items
    authService.logout().finally(() => {
      // Reset flag after backend call completes
      setTimeout(() => {
        isLoggingOut.current = false;
      }, 500);
    });
  }, []);

  /**
   * Fetch user data from API with transformation layer support
   *
   * Handles CurrentUserResult from transformed authService:
   * {
   *   success: boolean,
   *   user?: User,
   *   expiresAt?: number,
   *   error?: string
   * }
   *
   * Called after successful authentication to get full user profile.
   * Auth is via HttpOnly cookie - no token parameter needed.
   */
  const fetchUserData = useCallback(
    async (): Promise<{ success: boolean; role?: string; expiresAt?: number }> => {
      try {
        const result = await authService.getCurrentUser();

        // Handle transformed CurrentUserResult
        if (result.success && result.user) {
          const role = result.user.client_id === 'admin' ? 'admin' : result.user.role;

          dispatch({
            type: 'SET_USER',
            payload: { user: result.user, role },
          });
          return { success: true, role, expiresAt: result.expiresAt };
        } else {
          console.warn('[AuthContext] Invalid user response, logging out', {
            success: result.success,
            hasUser: !!result.user,
            error: result.error
          });
          logout();
          return { success: false };
        }
      } catch (error) {
        console.error('[AuthContext] Error fetching user data:', error);
        logout();
        return { success: false };
      }
    },
    [logout]
  );

  /**
   * HELPER FUNCTION: Refresh session
   * Extends the user's session by requesting a new token
   *
   * Called when:
   * - User clicks "Extend Session" in expiry warning modal
   *
   * Backend sets new HttpOnly cookie and returns expiresAt timestamp.
   *
   * @returns true if refresh successful, false otherwise
   */
  const refreshSession = useCallback(async (): Promise<boolean> => {
    setIsExtending(true);
    try {
      const result = await authService.refreshToken();

      if (result.success) {
        // Update session expiry from response
        if (result.expiresAt) {
          setSessionExpiresAt(result.expiresAt);
        }

        // Hide warning modal
        setShowExpiryWarning(false);
        return true;
      } else {
        console.error('[AuthContext] Failed to refresh session:', result.error);
        return false;
      }
    } catch (error) {
      console.error('[AuthContext] Error refreshing session:', error);
      return false;
    } finally {
      setIsExtending(false);
    }
  }, []);

  /**
   * Session expiry timer
   * Checks token expiry every second and shows warning when < 5 minutes remaining
   */
  useEffect(() => {
    if (!state.isAuthenticated || !sessionExpiresAt) return;

    const checkExpiry = () => {
      const now = Date.now();
      const remaining = Math.max(0, Math.floor((sessionExpiresAt - now) / 1000));

      setRemainingSeconds(remaining);

      // Show warning when less than threshold remaining
      if (remaining > 0 && remaining <= SESSION_WARNING_THRESHOLD_SECONDS && !showExpiryWarning) {
        setShowExpiryWarning(true);
      }

      // Auto-logout when expired (shouldn't happen if modal is shown)
      if (remaining === 0) {
        logout();
        window.location.href = '/login?sessionExpired=true';
      }
    };

    // Check immediately
    checkExpiry();

    // Check every second
    const timer = setInterval(checkExpiry, 1000);

    return () => clearInterval(timer);
  }, [state.isAuthenticated, sessionExpiresAt, showExpiryWarning, logout]);

  /**
   * Listen for 401 unauthorized events from ApiClient
   *
   * Event flow:
   * 1. ApiClient detects 401 response
   * 2. ApiClient emits 'auth:unauthorized' CustomEvent
   * 3. This listener catches it
   * 4. Triggers logout and redirect
   *
   * This decouples HTTP logic from auth logic (industry standard)
   */
  useEffect(() => {
    const handleUnauthorized = () => {
      logout();

      // Redirect to login with sessionExpired param (only if not already there)
      if (window.location.pathname !== '/login') {
        window.location.href = '/login?sessionExpired=true';
      }
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);

    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, [logout]);

  /**
   * Restore authentication state on mount
   *
   * Since auth is now via HttpOnly cookie, we can't check localStorage.
   * Instead, we call /me to see if the cookie is valid.
   */
  useEffect(() => {
    const restoreAuth = async () => {
      dispatch({ type: 'SET_LOADING', payload: true });

      // Try to fetch user data - if cookie is valid, this will succeed
      const result = await fetchUserData();

      if (result.success) {
        // User is authenticated - cookie was valid
        dispatch({
          type: 'SET_AUTHENTICATED',
          payload: { user: null, role: result.role || null },
        });

        // Restore session expiry timestamp for warning UI
        // /me now returns expires_at calculated from JWT exp claim
        if (result.expiresAt) {
          setSessionExpiresAt(result.expiresAt);
        }
      } else {
        // No valid session - user needs to log in
        dispatch({ type: 'SET_LOADING', payload: false });
      }

      // Clean up legacy localStorage items from previous implementation
      localStorage.removeItem('token');
      localStorage.removeItem('pendingToken');
    };

    restoreAuth();
  }, [fetchUserData]);

  /**
   * HELPER FUNCTION: Set authenticated state
   * Called after successful login or MFA completion
   *
   * Handles:
   * - Setting session expiry timestamp (for UI warning)
   * - Updating auth state
   * - Fetching user profile
   *
   * Note: The HttpOnly cookie is set by the backend - we just need to
   * track the expiresAt for the session expiry warning UI.
   *
   * @param expiresAt - Session expiry timestamp in milliseconds (from backend response)
   */
  const setAuthenticated = useCallback(
    (expiresAt?: number) => {
      // Set session expiry timestamp for UI warning
      if (expiresAt) {
        setSessionExpiresAt(expiresAt);
      }

      dispatch({
        type: 'SET_AUTHENTICATED',
        payload: { user: null, role: null },
      });

      // Fetch user profile
      fetchUserData();
    },
    [fetchUserData]
  );

  // Backward compatibility aliases
  const setToken = setAuthenticated;
  const login = setAuthenticated;

  /**
   * HELPER FUNCTION: Set MFA pending state
   * Called after initial login when MFA is required
   *
   * The pending_user_email cookie is managed by the backend.
   * This just sets the UI state.
   */
  const setMfaPending = useCallback(() => {
    dispatch({ type: 'SET_MFA_PENDING' });
  }, []);

  /**
   * @deprecated Use setMfaPending() instead
   * Kept for backward compatibility
   */
  const setPendingToken = useCallback((_token: string) => {
    dispatch({ type: 'SET_MFA_PENDING' });
  }, []);

  /**
   * Authenticated fetch wrapper
   *
   * This is a BACKUP to ApiClient for backward compatibility.
   * Prefer using ApiClient.get/post/put/delete for new code.
   *
   * Features:
   * - Includes credentials for HttpOnly cookie auth
   * - Adds Content-Type for POST/PUT
   * - Handles 401 as safety net (ApiClient is primary handler)
   *
   * Usage:
   *   const response = await authFetch('/assets');
   *   const data = await response.json();
   */
  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      // Prepend VITE_API_URL base (same as ApiClient in client.ts)
      const apiBaseUrl = import.meta.env.VITE_API_URL || '/core-api/v1';
      let normalizedUrl = url;

      // If relative URL without the base prefix, add it
      if (url.startsWith('/') && !url.startsWith(apiBaseUrl)) {
        normalizedUrl = `${apiBaseUrl}${url}`;
      }

      const headers: Record<string, string> = {
        ...(options.headers as Record<string, string> || {}),
      };

      // Auth is now via HttpOnly cookie - no Authorization header needed
      // The cookie is automatically sent with credentials: 'include'

      // Add Content-Type for POST/PUT if not specified
      if ((options.method === 'POST' || options.method === 'PUT') && !headers['Content-Type'] && !(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
      }

      try {
        const response = await fetch(normalizedUrl, {
          ...options,
          headers,
          credentials: 'include',
        });

        // Handle 401 as backup (ApiClient is primary handler)
        if (response.status === 401) {
          console.warn('[AuthContext] authFetch received 401 Unauthorized');
          logout();

          // Don't redirect here - let the event listener handle it
          // This prevents double-redirect when both ApiClient and authFetch handle same 401
        }

        return response;
      } catch (error) {
        console.error('[AuthContext] authFetch network error:', error);
        throw error;
      }
    },
    [logout]
  );

  // ===== IDLE TIMEOUT =====
  /**
   * Idle Timeout Handler
   *
   * Tracks user activity (mouse, keyboard, scroll, click) and shows
   * a warning after 15 minutes of inactivity. Logs out after 2 more minutes.
   *
   * Note: This is separate from session expiry (JWT timeout).
   * - Session expiry: JWT expires after 12 hours (configurable)
   * - Idle timeout: User inactive for 15 minutes
   */
  const handleIdleLogout = useCallback(() => {
    logout();
    window.location.href = '/login?idleTimeout=true';
  }, [logout]);

  const {
    showWarning: showIdleWarning,
    remainingSeconds: idleRemainingSeconds,
    resetIdleTimer,
  } = useIdleTimeout({
    onLogout: handleIdleLogout,
    enabled: state.isAuthenticated,
  });

  // Assemble context value
  const value: AuthContextType = {
    ...state,
    login,             // Alias for setAuthenticated (backward compat)
    setToken,          // Alias for setAuthenticated (backward compat)
    setAuthenticated,  // Preferred method
    setMfaPending,     // Set MFA pending state
    setPendingToken,   // Deprecated, kept for backward compat
    logout,
    authFetch,
    refreshSession,
    sessionExpiresAt,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      {/* Session Expiry Warning (JWT timeout - 5 min before expiry) */}
      <SessionExpiryWarning
        isOpen={showExpiryWarning && !showIdleWarning}
        remainingSeconds={remainingSeconds}
        onExtend={refreshSession}
        onLogout={logout}
        isExtending={isExtending}
      />
      {/* Idle Timeout Warning (15 min inactive - 2 min warning) */}
      <IdleTimeoutWarning
        isOpen={showIdleWarning}
        remainingSeconds={idleRemainingSeconds}
        onStayLoggedIn={resetIdleTimer}
        onLogout={logout}
      />
    </AuthContext.Provider>
  );
};

// ===== HOOK =====

/**
 * useAuth Hook
 *
 * Access authentication state and methods from any component
 *
 * Usage:
 *   const { isAuthenticated, user, logout, authFetch } = useAuth();
 *
 * Must be used within <AuthProvider>
 */
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
