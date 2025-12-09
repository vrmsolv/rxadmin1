/**
 * Authentication Context
 * Manages authentication state and provides auth utilities
 * 
 * Location: src/features/auth/context/AuthContext.tsx
 * 
 * ✅ UPDATED: Fixed fetchUserData to handle transformed CurrentUserResult
 * 
 * ============================================================================
 * STATE MANAGEMENT
 * ============================================================================
 * Uses useReducer for atomic state updates to prevent race conditions.
 * This ensures all related auth state (token, user, flags) update together.
 * 
 * ============================================================================
 * AUTHENTICATION FLOW
 * ============================================================================
 * 1. User logs in → pendingToken stored → isMfaPending = true
 * 2. User completes MFA (email OR authenticator) → full JWT token
 * 3. Token stored → isAuthenticated = true → user data fetched
 * 4. Token expires or 401 → logout → redirect to login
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
 * - setToken(token) - Complete authentication
 * - setPendingToken(token) - Set MFA pending state
 * - logout() - Clear all auth state
 * 
 * These hide useReducer complexity from the team.
 * ============================================================================
 */

import React, { createContext, useContext, useReducer, useEffect, useCallback, useRef } from 'react';
import { authService } from '../services/authService';

// ===== TYPE DEFINITIONS =====

export interface User {
  email: string;
  client_id: string;
  role: 'admin' | 'director' | 'manager' | 'technician';
  facility_id?: string;
  manager_facilities?: string[];
  assigned_technician?: string;
}

interface AuthState {
  isAuthenticated: boolean;
  isMfaPending: boolean;
  token: string | null;
  pendingToken: string | null;
  user: User | null;
  userRole: string | null;
  loading: boolean;
}

interface AuthContextType extends AuthState {
  login: (token: string) => void;
  setToken: (token: string) => void;
  setPendingToken: (token: string) => void;
  logout: () => void;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
}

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
 *    - Full login complete (user passed MFA)
 *    - Payload: { token, user, role }
 *    - Effects:
 *      • Sets isAuthenticated = true
 *      • Clears pendingToken
 *      • Stores user data
 *      • Sets loading = false
 * 
 * 3. SET_MFA_PENDING
 *    - User logged in, waiting for MFA verification
 *    - Payload: pendingToken string
 *    - Effects:
 *      • Sets isMfaPending = true
 *      • Sets isAuthenticated = false
 *      • Clears user data
 * 
 * 4. SET_USER
 *    - Updates user data after API fetch
 *    - Payload: { user, role }
 *    - Use: After successful /api/me call
 * 
 * 5. LOGOUT
 *    - Clears all authentication state
 *    - No payload
 *    - Effects: Resets to initial state (except loading = false)
 * 
 * Example Usage (internal only, team uses helper functions):
 *   dispatch({ type: 'SET_AUTHENTICATED', payload: { token, user, role }});
 *   dispatch({ type: 'LOGOUT' });
 */
type AuthAction =
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_AUTHENTICATED'; payload: { token: string; user: User | null; role: string | null } }
  | { type: 'SET_MFA_PENDING'; payload: string }
  | { type: 'SET_USER'; payload: { user: User; role: string } }
  | { type: 'LOGOUT' };

const initialState: AuthState = {
  isAuthenticated: false,
  isMfaPending: false,
  token: null,
  pendingToken: null,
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
        token: action.payload.token,
        pendingToken: null,
        user: action.payload.user,
        userRole: action.payload.role,
        loading: false,
      };

    case 'SET_MFA_PENDING':
      return {
        ...state,
        isAuthenticated: false,
        isMfaPending: true,
        token: null,
        pendingToken: action.payload,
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

// ===== UTILITY FUNCTIONS =====

/**
 * Parse JWT Token
 * 
 * ⚠️ SECURITY WARNING ⚠️
 * This is for CLIENT-SIDE UX ONLY - NOT for security or authorization!
 * 
 * Use cases (valid):
 * - Check token expiry to prevent unnecessary API calls
 * - Read role for UI display
 * - Extract user info for analytics
 * 
 * DO NOT use for:
 * - Authorization decisions (always validate on backend)
 * - Trusting user permissions
 * - Security-critical operations
 * 
 * The backend MUST validate all tokens. Client-side parsing is convenience only.
 */
function parseJwt(token: string): { exp?: number; role?: string } {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) {
      console.warn('[AuthContext] Invalid JWT format: missing payload section');
      return {};
    }
    
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (error) {
    console.warn('[AuthContext] Failed to parse JWT token:', error);
    return {};
  }
}

// ===== CONTEXT =====

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(authReducer, initialState);
  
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
   * - Clearing localStorage
   * - Resetting auth state
   * - Preventing duplicate logout calls
   */
  const logout = useCallback(() => {
    // Prevent double-logout
    if (isLoggingOut.current) {
      console.log('[AuthContext] Logout already in progress, skipping duplicate');
      return;
    }

    isLoggingOut.current = true;
    console.log('[AuthContext] Logging out user');
    
    // Clear storage
    localStorage.removeItem('token');
    localStorage.removeItem('pendingToken');
    
    // Reset state
    dispatch({ type: 'LOGOUT' });

    // Reset flag after delay to allow rapid re-login if needed
    setTimeout(() => {
      isLoggingOut.current = false;
    }, 1000);
  }, []);

  /**
   * ✅ FIXED: Fetch user data from API with transformation layer support
   * 
   * Now handles CurrentUserResult from transformed authService:
   * {
   *   success: boolean,
   *   user?: User,
   *   error?: string
   * }
   * 
   * Called after successful authentication to get full user profile
   */
  const fetchUserData = useCallback(
    async (token: string): Promise<void> => {
      try {
        console.log('[AuthContext] Fetching user data from /api/me');
        const result = await authService.getCurrentUser();

        console.log('[AuthContext] getCurrentUser result:', {
          success: result.success,
          hasUser: !!result.user,
          error: result.error
        });

        // ✅ Handle transformed CurrentUserResult
        if (result.success && result.user) {
          const role = result.user.client_id === 'admin' ? 'admin' : result.user.role;

          console.log('[AuthContext] User data fetched successfully:', {
            email: result.user.email,
            role,
          });

          dispatch({
            type: 'SET_USER',
            payload: { user: result.user, role },
          });
        } else {
          console.warn('[AuthContext] Invalid user response, logging out', {
            success: result.success,
            hasUser: !!result.user,
            error: result.error
          });
          logout();
        }
      } catch (error) {
        console.error('[AuthContext] Error fetching user data:', error);
        logout();
      }
    },
    [logout]
  );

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
    const handleUnauthorized = (event: Event) => {
      console.log('[AuthContext] Unauthorized event received');
      console.log('[AuthContext] Event type:', event.type);
      console.log('[AuthContext] Current auth state:', {
        isAuthenticated: state.isAuthenticated,
        hasToken: !!state.token,
        hasUser: !!state.user,
      });
      
      // 🔴 ADD YOUR TOAST HERE (temporarily using alert)
      // TODO: Replace with shared Toast component after V1/V2 comparison is complete
      alert('Session expired. Please log in again.');

      logout();
      
      // Redirect to login (only if not already there)
      if (window.location.pathname !== '/login') {
        console.log('[AuthContext] Redirecting to /login');
        window.location.href = '/login';
      }
    };

    console.log('[AuthContext] Registering auth:unauthorized event listener');
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    
    return () => {
      console.log('[AuthContext] Removing auth:unauthorized event listener');
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, [state.isAuthenticated, state.token, state.user, logout]);

  /**
   * Restore authentication state on mount
   * Checks localStorage for existing tokens and validates them
   */
  useEffect(() => {
    const restoreAuth = async () => {
      console.log('[AuthContext] Starting authentication state restoration');
      dispatch({ type: 'SET_LOADING', payload: true });

      const storedToken = localStorage.getItem('token');
      const storedPending = localStorage.getItem('pendingToken');

      // Check for full authentication token
      if (storedToken) {
        console.log('[AuthContext] Found stored token, validating...');
        const { exp, role } = parseJwt(storedToken);
        const isExpired = exp ? exp * 1000 < Date.now() : false;

        if (isExpired) {
          console.warn('[AuthContext] Stored token expired, clearing');
          localStorage.removeItem('token');
          dispatch({ type: 'LOGOUT' });
        } else {
          console.log('[AuthContext] Token valid, restoring authenticated session');
          dispatch({
            type: 'SET_AUTHENTICATED',
            payload: { token: storedToken, user: null, role: role || null },
          });
          await fetchUserData(storedToken);
        }
      }
      // Check for pending MFA token
      else if (storedPending) {
        console.log('[AuthContext] Found pending MFA token, restoring MFA state');
        dispatch({ type: 'SET_MFA_PENDING', payload: storedPending });
      }
      // No tokens found
      else {
        console.log('[AuthContext] No stored tokens found, user needs to log in');
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    };

    restoreAuth();
  }, [fetchUserData]);

  /**
   * HELPER FUNCTION: Set authentication token
   * Called after successful MFA completion
   * 
   * Handles:
   * - Storing token in localStorage
   * - Clearing pending MFA token
   * - Updating auth state
   * - Fetching user profile
   */
  const setToken = useCallback(
    (newToken: string) => {
      console.log('[AuthContext] Setting authentication token (login complete)');
      localStorage.setItem('token', newToken);
      localStorage.removeItem('pendingToken');

      const { role } = parseJwt(newToken);
      dispatch({
        type: 'SET_AUTHENTICATED',
        payload: { token: newToken, user: null, role: role || null },
      });

      fetchUserData(newToken);
    },
    [fetchUserData]
  );

  /**
   * HELPER FUNCTION: Set pending token
   * Called after initial login, before MFA verification
   * 
   * Handles:
   * - Storing pending token
   * - Setting MFA pending state
   * - User stays on MFA verification page
   */
  const setPendingToken = useCallback((pendingToken: string) => {
    console.log('[AuthContext] Setting pending MFA token');
    localStorage.setItem('pendingToken', pendingToken);
    dispatch({ type: 'SET_MFA_PENDING', payload: pendingToken });
  }, []);

  /**
   * Authenticated fetch wrapper
   * 
   * This is a BACKUP to ApiClient for backward compatibility.
   * Prefer using ApiClient.get/post/put/delete for new code.
   * 
   * Features:
   * - Automatically adds Authorization header
   * - Adds Content-Type for POST/PUT
   * - Handles 401 as safety net (ApiClient is primary handler)
   * - Includes credentials for cookies
   * 
   * Usage:
   *   const response = await authFetch('/api/assets');
   *   const data = await response.json();
   */
  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      console.log('[AuthContext] authFetch called:', {
        url,
        method: options.method || 'GET',
        hasToken: !!state.token,
      });

    // ============================================================
    // FIX: Normalize URL to match ApiClient behavior
    // ============================================================
    let normalizedUrl = url;
    
    // If relative URL without /api prefix, add it
    if (url.startsWith('/') && !url.startsWith('/api/')) {
      normalizedUrl = `/api${url}`;
      console.log('[AuthContext] Prepended /api:', normalizedUrl);
    }
      
      const headers: Record<string, string> = {
        ...(options.headers as Record<string, string> || {}),
      };

      // Add auth token if available
      if (state.token) {
        headers['Authorization'] = `Bearer ${state.token}`;
      }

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
          console.log('[AuthContext] Triggering logout (backup handler)');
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
    [state.token, logout]
  );

  // Assemble context value
  const value: AuthContextType = {
    ...state,
    login: setToken, // Alias for backwards compatibility
    setToken,
    setPendingToken,
    logout,
    authFetch,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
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