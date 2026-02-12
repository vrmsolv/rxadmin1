/**
 * License Context
 *
 * Manages license state and provides license utilities across the app.
 *
 * ============================================================================
 * PURPOSE
 * ============================================================================
 * - Fetches and caches module licenses on mount (after auth)
 * - Provides `isLicensed(moduleName)` for quick license checks
 * - Provides `getModuleState(moduleName)` for detailed state
 * - Supports facility-specific license lookups
 * - Handles loading and error states
 *
 * ============================================================================
 * USAGE
 * ============================================================================
 * ```tsx
 * const { isLicensed, getModuleState, modules, loading } = useLicense();
 *
 * // Quick boolean check
 * if (isLicensed('rxasset')) {
 *   // User has access to RxAsset
 * }
 *
 * // Detailed state check
 * const state = getModuleState('rxasset'); // 'licensed', 'expired', 'maintenance', etc.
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
 * @see Module_Landing_Todo.md for state definitions
 * @module context/LicenseContext
 */

import React, { createContext, useContext, useReducer, useEffect, useCallback } from 'react';
import { licenseService, LicenseMap } from '../services/licenseService';
import { useAuth } from './AuthContext';
import type { ApiModuleResponse, ModuleState } from '../types/module.types';
import { getModuleState as computeModuleState } from '../types/module.types';

// ============================================================================
// TYPES
// ============================================================================

interface LicenseState {
  /** Full module data from API */
  modules: ApiModuleResponse[];
  /** Legacy license map for backward compatibility */
  licenses: LicenseMap;
  /** Current facility ID for license lookups */
  facilityId: number | null;
  /** Loading state during fetch */
  loading: boolean;
  /** Error message if fetch failed */
  error: string | null;
  /** Whether licenses have been fetched at least once */
  initialized: boolean;
}

interface LicenseContextType extends LicenseState {
  /** Check if a specific module is licensed (boolean) */
  isLicensed: (moduleName: string) => boolean;
  /** Get detailed module state for rendering */
  getModuleState: (moduleName: string) => ModuleState;
  /** Get full module data by name */
  getModule: (moduleName: string) => ApiModuleResponse | undefined;
  /** Refresh licenses from API */
  refreshLicenses: (facilityId?: number) => Promise<void>;
  /** Set facility ID for license lookups */
  setFacilityId: (facilityId: number | null) => void;
}

// ============================================================================
// REDUCER
// ============================================================================

type LicenseAction =
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_MODULES'; payload: { modules: ApiModuleResponse[]; facilityId: number | null } }
  | { type: 'SET_ERROR'; payload: string }
  | { type: 'SET_FACILITY_ID'; payload: number | null }
  | { type: 'RESET' };

const initialState: LicenseState = {
  modules: [],
  licenses: {},
  facilityId: null,
  loading: true,
  error: null,
  initialized: false,
};

function licenseReducer(state: LicenseState, action: LicenseAction): LicenseState {
  switch (action.type) {
    case 'SET_LOADING':
      return { ...state, loading: action.payload };

    case 'SET_MODULES': {
      // Build legacy license map from module data
      const licenses: LicenseMap = {};
      action.payload.modules.forEach((m) => {
        const moduleState = computeModuleState(m);
        licenses[m.module_name] = moduleState === 'licensed';
      });

      return {
        ...state,
        modules: action.payload.modules,
        licenses,
        facilityId: action.payload.facilityId,
        loading: false,
        error: null,
        initialized: true,
      };
    }

    case 'SET_ERROR':
      return {
        ...state,
        error: action.payload,
        loading: false,
        initialized: true,
      };

    case 'SET_FACILITY_ID':
      return {
        ...state,
        facilityId: action.payload,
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
  const { isAuthenticated, user } = useAuth();

  /**
   * Fetch modules with licenses from API
   */
  const fetchModules = useCallback(async (facilityId?: number) => {
    dispatch({ type: 'SET_LOADING', payload: true });

    const result = await licenseService.getModulesWithLicenses(facilityId);

    if (result.success && result.data) {
      dispatch({
        type: 'SET_MODULES',
        payload: {
          modules: result.data,
          facilityId: facilityId ?? null,
        },
      });
    } else {
      console.error('[LicenseContext] Failed to load modules:', result.error);
      dispatch({ type: 'SET_ERROR', payload: result.error || 'Failed to load modules' });
    }
  }, []);

  /**
   * Public method to refresh licenses
   */
  const refreshLicenses = useCallback(async (facilityId?: number) => {
    if (isAuthenticated) {
      await fetchModules(facilityId ?? state.facilityId ?? undefined);
    }
  }, [isAuthenticated, fetchModules, state.facilityId]);

  /**
   * Set facility ID and refetch licenses
   */
  const setFacilityId = useCallback((facilityId: number | null) => {
    dispatch({ type: 'SET_FACILITY_ID', payload: facilityId });
    if (isAuthenticated) {
      fetchModules(facilityId ?? undefined);
    }
  }, [isAuthenticated, fetchModules]);

  /**
   * Get full module data by name
   */
  const getModule = useCallback((moduleName: string): ApiModuleResponse | undefined => {
    // Direct match first
    let module = state.modules.find((m) => m.module_name === moduleName);
    if (module) return module;

    // Case-insensitive fallback
    const lowerName = moduleName.toLowerCase();
    module = state.modules.find((m) => m.module_name.toLowerCase() === lowerName);
    return module;
  }, [state.modules]);

  /**
   * Get detailed module state for rendering
   */
  const getModuleState = useCallback((moduleName: string): ModuleState => {
    const module = getModule(moduleName);
    if (!module) {
      return 'no_license';
    }
    return computeModuleState(module);
  }, [getModule]);

  /**
   * Check if a module is licensed (boolean)
   *
   * @param moduleName - Module name (case-insensitive matching)
   * @returns true if licensed and accessible, false otherwise
   */
  const isLicensed = useCallback((moduleName: string): boolean => {
    const moduleState = getModuleState(moduleName);
    return moduleState === 'licensed';
  }, [getModuleState]);

  /**
   * Fetch licenses when authenticated
   * Reset when logged out
   */
  useEffect(() => {
    if (isAuthenticated) {
      // Get facility_id from user context and convert to number
      const userFacilityId = user?.facility_id 
        ? parseInt(user.facility_id, 10) 
        : undefined;
      
      // Only pass if it's a valid number
      fetchModules(userFacilityId && !isNaN(userFacilityId) ? userFacilityId : undefined);
    } else {
      dispatch({ type: 'RESET' });
    }
  }, [isAuthenticated, user, fetchModules]);

  // ============================================================================
  // CONTEXT VALUE
  // ============================================================================

  const value: LicenseContextType = {
    ...state,
    isLicensed,
    getModuleState,
    getModule,
    refreshLicenses,
    setFacilityId,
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
 * const { isLicensed, getModuleState, modules, loading, error } = useLicense();
 *
 * if (loading) return <Spinner />;
 *
 * // Boolean check
 * if (!isLicensed('rxasset')) return <AccessDenied />;
 *
 * // Detailed state for UI rendering
 * const state = getModuleState('rxasset');
 * if (state === 'maintenance') return <MaintenanceMessage />;
 * if (state === 'expired') return <ExpiredMessage />;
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
