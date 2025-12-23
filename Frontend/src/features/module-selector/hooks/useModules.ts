/**
 * useModules Hook
 * 
 * Custom hook for managing module data fetching and state.
 * Handles loading, error states, and provides memoized module data.
 * 
 * Features:
 * - Automatic data fetching on mount
 * - Loading and error state management
 * - Memoized return values to prevent unnecessary re-renders
 * - Cleanup on unmount
 * - Module names extraction for animations
 * 
 * @module hooks/useModules
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { moduleService } from '../services/moduleService';
import type { Module } from '../types/module.types';

/**
 * Return type for useModules hook
 */
interface UseModulesReturn {
  /** Array of available modules */
  modules: Module[];
  
  /** Loading state */
  isLoading: boolean;
  
  /** Error message if any */
  error: string | null;
  
  /** Refetch modules */
  refetch: () => Promise<void>;
  
  /** Module names for animations */
  moduleNames: string[];
  
  /** Get a module by ID */
  getModuleById: (id: string) => Module | undefined;
  
  /** Get active modules only */
  activeModules: Module[];
  
  /** Get inactive modules only */
  inactiveModules: Module[];
}

/**
 * useModules Hook
 * 
 * Fetches and manages module data with proper state management.
 * 
 * @returns {UseModulesReturn} Module data and state
 * 
 * @example
 * ```tsx
 * function ModuleLanding() {
 *   const { modules, isLoading, error, refetch, activeModules } = useModules();
 *   
 *   if (isLoading) return <LoadingSpinner />;
 *   if (error) return <ErrorMessage message={error} onRetry={refetch} />;
 *   
 *   return <ModuleGrid modules={modules} />;
 * }
 * ```
 */
export const useModules = (): UseModulesReturn => {
  const [modules, setModules] = useState<Module[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Fetch modules from service
   * Memoized to prevent recreation on every render
   */
  const fetchModules = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      const data = await moduleService.getModulesWithFallback();
      
      // Sort by displayOrder
      const sortedData = [...data].sort((a, b) => 
        (a.displayOrder || 0) - (b.displayOrder || 0)
      );
      
      setModules(sortedData);
    } catch (err) {
      const errorMessage = err instanceof Error 
        ? err.message 
        : 'Failed to load modules';
      setError(errorMessage);
      console.error('[useModules] Error fetching modules:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  /**
   * Initial fetch on mount
   */
  useEffect(() => {
    let isMounted = true;

    const loadModules = async () => {
      if (isMounted) {
        await fetchModules();
      }
    };

    loadModules();

    return () => {
      isMounted = false;
    };
  }, [fetchModules]);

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
   * Get only active modules
   */
  const activeModules = useMemo(
    () => modules.filter((m) => m.status === 'active'),
    [modules]
  );

  /**
   * Get only inactive modules
   */
  const inactiveModules = useMemo(
    () => modules.filter((m) => m.status !== 'active'),
    [modules]
  );

  // Memoize return object to prevent unnecessary re-renders
  return useMemo(
    () => ({
      modules,
      isLoading,
      error,
      refetch: fetchModules,
      moduleNames,
      getModuleById,
      activeModules,
      inactiveModules,
    }),
    [modules, isLoading, error, fetchModules, moduleNames, getModuleById, activeModules, inactiveModules]
  );
};