/**
 * useModules Hook
 *
 * Custom hook for managing module data with license information.
 * Merges API module data with static FE metadata (routes, requiredRole).
 *
 * ============================================================================
 * DATA SOURCES
 * ============================================================================
 * | Source    | Data                                    |
 * |-----------|-----------------------------------------|
 * | API       | module_name, display_name, icon, color, |
 * |           | display_order, is_active, license       |
 * | Frontend  | route, requiredRole                     |
 *
 * ============================================================================
 * USAGE
 * ============================================================================
 * ```tsx
 * function ModuleLanding() {
 *   const { modules, isLoading, error, refetch } = useModules();
 *
 *   if (isLoading) return <LoadingSpinner />;
 *   if (error) return <ErrorMessage message={error} onRetry={refetch} />;
 *
 *   return <ModuleGrid modules={modules} />;
 * }
 * ```
 *
 * @module hooks/useModules
 */

import { useCallback, useMemo } from 'react';
import { useLicense } from '../contexts/LicenseContext';
import type { Module, ApiModuleResponse } from '../types/module.types';

// ============================================================================
// STATIC FE METADATA
// ============================================================================

/**
 * Frontend-only metadata that isn't in the database.
 * Keyed by module_name (lowercase).
 */
const FE_MODULE_METADATA: Record<string, { route: string; requiredRole?: 'admin' | 'director' }> = {
  rxasset: {
    route: '/rxasset/dashboard',
  },
  rxadmin: {
    route: '/admin/clientmanagement',
    requiredRole: 'admin',
  },
  rxcatalog: {
    route: '/rxcatalog/dashboard',
  },
  rxplan: {
    route: '/rxplan/dashboard',
  },
  rxsimulate: {
    route: '/rxsimulate/dashboard',
  },
  rxorder: {
    route: '/rxorder/dashboard',
  },
  rxdetect: {
    route: '/rxdetect/dashboard',
  },
  rxuse: {
    route: '/rxuse/dashboard',
  },
  rxintegrate: {
    route: '/rxintegrate/dashboard',
  },
};

// ============================================================================
// TYPES
// ============================================================================

/**
 * Return type for useModules hook
 */
interface UseModulesReturn {
  /** Array of available modules (merged API + FE data) */
  modules: Module[];

  /** Loading state */
  isLoading: boolean;

  /** Error message if any */
  error: string | null;

  /** Refetch modules */
  refetch: (facilityId?: number) => Promise<void>;

  /** Module names for animations */
  moduleNames: string[];

  /** Get a module by ID */
  getModuleById: (id: string) => Module | undefined;

  /** Get active modules only (is_active && licensed) */
  activeModules: Module[];

  /** Get inactive modules only */
  inactiveModules: Module[];

  /** Current facility ID */
  facilityId: number | null;

  /** Set facility ID (triggers refetch) */
  setFacilityId: (facilityId: number | null) => void;
}

// ============================================================================
// COLOR PALETTE - Soft gradient backgrounds
// ============================================================================

/**
 * Map solid colors to soft gradient backgrounds for modern aesthetic (5% stronger tone)
 */
const GRADIENT_COLORS: Record<string, string> = {
  blue: 'linear-gradient(135deg, #E0EFFE 0%, #BFD7FE 100%)',
  green: 'linear-gradient(135deg, #ECFDF5 0%, #b7f9df 100%)',
  purple: 'linear-gradient(135deg, #FAF0FE 0%, #F1D8F8 100%)',
  orange: 'linear-gradient(135deg, #FFF5E8 0%, #FFE4CC 100%)',
  red: 'linear-gradient(135deg, #FEE8E8 0%, #FCCCCF 100%)',
  yellow: 'linear-gradient(135deg, #FFF9DF 0%, #FFE9B5 100%)',
  indigo: 'linear-gradient(135deg, #E7EDFF 0%, #D0D9FF 100%)',
  pink: 'linear-gradient(135deg, #FDE5F1 0%, #FDD0E5 100%)',
  teal: 'linear-gradient(135deg, #E8F9F7 0%, #C0F1E8 100%)',
};

/**
 * Map icon key from API to frontend icon type
 */
function mapIconKey(apiIcon: string): Module['icon'] {
  const iconMap: Record<string, Module['icon']> = {
    // Lucide icon names from API
    users: 'admin',
    box: 'asset',
    book: 'catalog',
    calendar: 'plan',
    activity: 'simulate',
    'shopping-cart': 'order',
    'alert-triangle': 'detect',
    'bar-chart': 'use',
    link: 'integrate',
    
    // Legacy Heroicon names
    Building2: 'asset',
    Package: 'catalog',
    Shield: 'admin',
    Calendar: 'plan',
    Activity: 'simulate',
    ShoppingCart: 'order',
    AlertTriangle: 'detect',
    BarChart: 'use',
    Link: 'integrate',
    
    // Direct mappings (if API uses same names)
    asset: 'asset',
    catalog: 'catalog',
    admin: 'admin',
    plan: 'plan',
    simulate: 'simulate',
    order: 'order',
    detect: 'detect',
    use: 'use',
    integrate: 'integrate',
  };
  return iconMap[apiIcon] || 'catalog';
}

/**
 * Merge API module data with FE metadata
 */
function mergeModuleData(apiModule: ApiModuleResponse): Module {
  const feData = FE_MODULE_METADATA[apiModule.module_name.toLowerCase()] || {
    route: `/${apiModule.module_name}/dashboard`,
  };

  // Map color to soft gradient background
  const colorKey = apiModule.color.toLowerCase();
  let color = GRADIENT_COLORS[colorKey] || GRADIENT_COLORS.blue; // Default to blue gradient

  return {
    id: apiModule.module_name,
    name: apiModule.display_name,
    description: apiModule.description,
    route: feData.route,
    icon: mapIconKey(apiModule.icon),
    color: color,
    displayOrder: apiModule.display_order,
    requiredRole: feData.requiredRole,
    is_active: apiModule.is_active,
    license: apiModule.license,
  };
}

// ============================================================================
// HOOK
// ============================================================================

/**
 * useModules Hook
 *
 * Fetches modules from API via LicenseContext and merges with FE metadata.
 *
 * @returns {UseModulesReturn} Module data and state
 */
export const useModules = (): UseModulesReturn => {
  const {
    modules: apiModules,
    loading,
    error,
    refreshLicenses,
    facilityId,
    setFacilityId,
  } = useLicense();

  /**
   * Merged modules (API + FE metadata)
   */
  const modules = useMemo(() => {
    if (!apiModules || apiModules.length === 0) {
      return [];
    }

    return apiModules
      .map(mergeModuleData)
      .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
  }, [apiModules]);

  /**
   * Refetch modules
   */
  const refetch = useCallback(async (newFacilityId?: number) => {
    await refreshLicenses(newFacilityId);
  }, [refreshLicenses]);

  /**
   * Extract module names for text flip animation
   */
  const moduleNames = useMemo(
    () => modules.map((module) => module.name),
    [modules]
  );

  /**
   * Get a module by its ID
   */
  const getModuleById = useCallback(
    (id: string): Module | undefined => {
      return modules.find((m) => m.id === id);
    },
    [modules]
  );

  /**
   * Get only active modules (is_active && has valid license)
   */
  const activeModules = useMemo(
    () => modules.filter((m) => {
      if (!m.is_active) return false;
      if (!m.license) return false;
      return m.license.license_status === 'active';
    }),
    [modules]
  );

  /**
   * Get only inactive modules
   */
  const inactiveModules = useMemo(
    () => modules.filter((m) => {
      if (!m.is_active) return true;
      if (!m.license) return true;
      return m.license.license_status !== 'active';
    }),
    [modules]
  );

  // Memoize return object to prevent unnecessary re-renders
  return useMemo(
    () => ({
      modules,
      isLoading: loading,
      error,
      refetch,
      moduleNames,
      getModuleById,
      activeModules,
      inactiveModules,
      facilityId,
      setFacilityId,
    }),
    [modules, loading, error, refetch, moduleNames, getModuleById, activeModules, inactiveModules, facilityId, setFacilityId]
  );
};
