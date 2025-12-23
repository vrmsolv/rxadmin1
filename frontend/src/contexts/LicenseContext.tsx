/**
 * License Context
 * 
 * Manages license state and provides license utilities across the app.
 * 
 * Location: src/features/license/context/LicenseContext.tsx
 * 
 * ============================================================================
 * PURPOSE
 * ============================================================================
 * - Fetches and caches module licenses on mount (after auth)
 * - Provides `isLicensed(moduleName)` for quick license checks
 * - Handles loading and error states
 * - Refreshes licenses when needed
 * 
 * ============================================================================
 * USAGE
 * ============================================================================
 * ```tsx
 * // In component
 * const { isLicensed, licenses, loading } = useLicense();
 * 
 * if (isLicensed('RxAsset')) {
 *   // User has access to RxAsset
 * }
 * ```
 * 
 * ============================================================================
 * PROVIDER SETUP
 * ============================================================================
 * ```tsx
 * // In App.tsx - wrap INSIDE AuthProvider
 * <AuthProvider>
 *   <LicenseProvider>
 *     <App />
 *   </LicenseProvider>
 * </AuthProvider>
 * ```
 * 
 * ============================================================================
 * STATE MANAGEMENT
 * ============================================================================
 * Uses useReducer for atomic state updates (same pattern as AuthContext).
 * Licenses are fetched once on auth, then cached in state.
 * 
 * @module context/LicenseContext
 */

import React, { createContext, useContext, useReducer, useEffect, useCallback } from 'react';
import { licenseService, LicenseMap } from '../services/licenseService';
import { useAuth } from './AuthContext';

// ============================================================================
// TYPES
// ============================================================================

interface LicenseState {
  /** Map of module names to licensed status */
  licenses: LicenseMap;
  /** Loading state during fetch */
  loading: boolean;
  /** Error message if fetch failed */
  error: string | null;
  /** Whether licenses have been fetched at least once */
  initialized: boolean;
}

interface LicenseContextType extends LicenseState {
  /** Check if a specific module is licensed */
  isLicensed: (moduleName: string) => boolean;
  /** Refresh licenses from API */
  refreshLicenses: () => Promise<void>;
}

// ============================================================================
// REDUCER
// ============================================================================

type LicenseAction =
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_LICENSES'; payload: LicenseMap }
  | { type: 'SET_ERROR'; payload: string }
  | { type: 'RESET' };

const initialState: LicenseState = {
  licenses: {},
  loading: true,
  error: null,
  initialized: false,
};

function licenseReducer(state: LicenseState, action: LicenseAction): LicenseState {
  switch (action.type) {
    case 'SET_LOADING':
      return { ...state, loading: action.payload };

    case 'SET_LICENSES':
      return {
        ...state,
        licenses: action.payload,
        loading: false,
        error: null,
        initialized: true,
      };

    case 'SET_ERROR':
      return {
        ...state,
        error: action.payload,
        loading: false,
        initialized: true,
      };

    case 'RESET':
      return initialState;

    default:
      return state;
  }
}

// ============================================================================
// CONTEXT
// ============================================================================

const LicenseContext = createContext<LicenseContextType | undefined>(undefined);

// ============================================================================
// PROVIDER
// ============================================================================

export const LicenseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(licenseReducer, initialState);
  const { isAuthenticated, token } = useAuth();

  /**
   * Fetch licenses from API
   */
  const fetchLicenses = useCallback(async () => {
    console.log('[LicenseContext] Fetching licenses');
    dispatch({ type: 'SET_LOADING', payload: true });

    const result = await licenseService.getModuleLicenses();

    console.log('[LicenseContext] Service result:', result);

    if (result.success && result.data) {
      console.log('[LicenseContext] Licenses loaded successfully');
      console.log('[LicenseContext] License keys:', Object.keys(result.data));
      console.log('[LicenseContext] License data:', result.data);
      dispatch({ type: 'SET_LICENSES', payload: result.data });
    } else {
      console.error('[LicenseContext] Failed to load licenses:', result.error);
      dispatch({ type: 'SET_ERROR', payload: result.error || 'Failed to load licenses' });
    }
  }, []);

  /**
   * Public method to refresh licenses
   */
  const refreshLicenses = useCallback(async () => {
    if (isAuthenticated) {
      await fetchLicenses();
    }
  }, [isAuthenticated, fetchLicenses]);

  /**
   * Check if a module is licensed
   * 
   * @param moduleName - Module name (case-insensitive matching attempted)
   * @returns true if licensed, false otherwise
   */
  const isLicensed = useCallback((moduleName: string): boolean => {
    console.log(`[LicenseContext] Checking license for: "${moduleName}"`);
    console.log('[LicenseContext] Available licenses:', state.licenses);
    
    // Direct match first
    if (state.licenses[moduleName] !== undefined) {
      console.log(`[LicenseContext] Direct match found: ${state.licenses[moduleName]}`);
      return state.licenses[moduleName];
    }

    // Case-insensitive fallback
    const lowerName = moduleName.toLowerCase();
    for (const [key, value] of Object.entries(state.licenses)) {
      if (key.toLowerCase() === lowerName) {
        console.log(`[LicenseContext] Case-insensitive match found: ${key} = ${value}`);
        return value;
      }
    }

    // Not found = not licensed
    console.warn(`[LicenseContext] Module "${moduleName}" not found in licenses`);
    return false;
  }, [state.licenses]);

  /**
   * Fetch licenses when authenticated
   * Reset when logged out
   */
  useEffect(() => {
    if (isAuthenticated && token) {
      console.log('[LicenseContext] User authenticated, fetching licenses');
      fetchLicenses();
    } else {
      console.log('[LicenseContext] User not authenticated, resetting licenses');
      dispatch({ type: 'RESET' });
    }
  }, [isAuthenticated, token, fetchLicenses]);

  // ============================================================================
  // CONTEXT VALUE
  // ============================================================================

  const value: LicenseContextType = {
    ...state,
    isLicensed,
    refreshLicenses,
  };

  return (
    <LicenseContext.Provider value={value}>
      {children}
    </LicenseContext.Provider>
  );
};

// ============================================================================
// HOOK
// ============================================================================

/**
 * useLicense Hook
 * 
 * Access license state and methods from any component.
 * 
 * @example
 * ```tsx
 * const { isLicensed, licenses, loading, error } = useLicense();
 * 
 * if (loading) return <Spinner />;
 * if (!isLicensed('RxAsset')) return <AccessDenied />;
 * ```
 * 
 * Must be used within <LicenseProvider>
 */
export const useLicense = (): LicenseContextType => {
  const context = useContext(LicenseContext);
  if (!context) {
    throw new Error('useLicense must be used within a LicenseProvider');
  }
  return context;
};