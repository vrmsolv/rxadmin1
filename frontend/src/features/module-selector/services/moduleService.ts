/**
 * Module Service
 * 
 * Service layer for module-related operations including:
 * - Fetching available modules for the current user
 * - Checking module access/permissions
 * - Module metadata management
 * 
 * ============================================================================
 * ARCHITECTURE OVERVIEW
 * ============================================================================
 * This service acts as an abstraction layer between the frontend components
 * and the backend API. It provides a clean interface for module operations
 * and handles the transition from development (static data) to production
 * (real API).
 * 
 * ============================================================================
 * DEVELOPMENT vs PRODUCTION
 * ============================================================================
 * 
 * DEVELOPMENT (Current):
 * - USE_API = false
 * - Returns hardcoded module list
 * - No backend required
 * - Good for frontend development and testing
 * 
 * PRODUCTION (Future):
 * - USE_API = true (change one line!)
 * - Calls real backend API
 * - Returns modules based on client subscription
 * - Multi-tenant support
 * 
 * ============================================================================
 * MULTI-TENANT SUBSCRIPTION MODEL
 * ============================================================================
 * 
 * Your business model:
 * - Each healthcare client (MD Anderson, Cleveland Clinic, etc.) has different module subscriptions
 * - Some clients have RxAsset + RxPlan
 * - Others have RxAsset + RxDetect + RxIntegrate
 * - Backend API returns ONLY modules the client subscribed to
 * 
 * This prevents:
 * - Users seeing modules they don't have access to
 * - Security issues (can't just type URL to access module)
 * - Manual configuration per client
 * 
 * ============================================================================
 * MODULE COLOR PALETTE
 * ============================================================================
 * 
 * Each module has a distinct brand color for visual identification:
 * 
 * | Module       | Color   | Hex       |
 * |--------------|---------|-----------|
 * | RxPlan       | Teal    | #0d9488   |
 * | RxAsset      | Sky Blue| #22aff5   | (PRIMARY MODULE)
 * | RxSimulate   | Purple  | #7c3aed   |
 * | RxOrder      | Orange  | #ea580c   |
 * | RxDetect     | Rose    | #e11d48   |
 * | RxUse        | Amber   | #d97706   |
 * | RxIntegrate  | Indigo  | #4f46e5   |
 * | RxAdmin      | Slate   | #475569   |
 * | RxCatalog    | Emerald | #059669   |
 * 
 * ============================================================================
 * BACKEND API COMPATIBILITY
 * ============================================================================
 * Maintains exact same endpoints and data structures as backend expects.
 * NO breaking changes to API contracts.
 * 
 * @module services/moduleService
 */

import { ApiClient } from '../../../services/api/client';
import type { Module, ModuleAccessResponse, ModuleStatus } from '../types/module.types';

/**
 * Module Service Class
 * 
 * Handles all module-related API operations with proper error handling
 * and response transformation.
 * 
 * Design Pattern: Singleton
 * - One instance shared across the app
 * - Maintains consistent state
 * - Easy to mock for testing
 * 
 * @class ModuleService
 */
class ModuleService {
  /**
   * Base API endpoint for module operations
   * All module-related endpoints start with this path
   */
  private readonly baseEndpoint = '/modules';
  
  /**
   * ========================================================================
   * ðŸš¨ TOGGLE THIS FLAG WHEN BACKEND API IS READY ðŸš¨
   * ========================================================================
   * 
   * USE_API Flag Controls Data Source:
   * 
   * false = DEVELOPMENT MODE (Current)
   *   - Uses getStaticModules() below
   *   - Returns hardcoded module list
   *   - No backend required
   *   - Perfect for frontend development
   * 
   * true = PRODUCTION MODE (Future)
   *   - Calls real backend API endpoints
   *   - Returns modules based on client subscription
   *   - Falls back to static if API fails
   *   - Multi-tenant support
   * 
   * WHEN TO CHANGE:
   * - Backend team creates GET /api/modules/available endpoint
   * - Database has clients, modules, subscriptions tables
   * - Ready to test with real data
   * 
   * HOW TO CHANGE:
   * - Change this one line: private readonly USE_API = true;
   * - Test with different client accounts
   * - Verify subscriptions work correctly
   * 
   * ========================================================================
   */
  private readonly USE_API = false;

  /**
   * Fetch all available modules for the current user
   * 
   * BACKEND ENDPOINT (when USE_API = true):
   * GET /api/modules/available
   * Headers: { Authorization: "Bearer <jwt_token>" }
   * 
   * BACKEND LOGIC:
   * 1. Extract client_id from JWT token
   * 2. Query database:
   *    SELECT m.* FROM modules m
   *    JOIN client_subscriptions cs ON m.module_id = cs.module_id
   *    WHERE cs.client_id = <client_id> AND cs.status = 'active'
   * 3. Return JSON array of modules
   * 
   * FRONTEND BEHAVIOR:
   * - If USE_API = false: Returns static modules (development)
   * - If USE_API = true: Calls API, falls back to static if fails
   * 
   * @returns Promise<Module[]> Array of modules with access information
   * @throws Error if API call fails AND fallback fails
   * 
   * @example
   * ```ts
   * try {
   *   const modules = await moduleService.getAvailableModules();
   *   console.log('Available modules:', modules.map(m => m.name));
   * } catch (error) {
   *   console.error('Failed to load modules:', error);
   * }
   * ```
   */
  async getAvailableModules(): Promise<Module[]> {
    if (this.USE_API) {
      /**
       * PRODUCTION PATH - Real API Call
       * 
       * This path is used when backend is ready and USE_API = true
       * It calls the real API and handles errors gracefully
       */
      try {
        console.log('[ModuleService] Fetching modules from backend API');
        const response = await ApiClient.get<Module[]>(`${this.baseEndpoint}/available`);
        const modules = response?.data ?? [];
        console.log('[ModuleService] API returned', modules.length, 'modules');
        return modules;
      } catch (error) {
        console.error('[ModuleService] API call failed, using static fallback:', error);
        // Graceful degradation: If API fails, use static modules
        return this.getStaticModules();
      }
    } else {
      /**
       * DEVELOPMENT PATH - Static Modules
       * 
       * This path is used during development when backend isn't ready
       * Returns hardcoded modules from getStaticModules()
       */
      console.log('[ModuleService] Using static modules (development mode)');
      console.log('[ModuleService] To use real API, set USE_API = true');
      return this.getStaticModules();
    }
  }

  /**
   * Check if user has access to a specific module
   * 
   * BACKEND ENDPOINT (when USE_API = true):
   * GET /api/modules/:moduleId/access
   * Headers: { Authorization: "Bearer <jwt_token>" }
   * 
   * BACKEND LOGIC:
   * 1. Extract client_id from JWT token
   * 2. Query: Is this module in client's active subscriptions?
   * 3. Return { hasAccess: true/false, reason: "..." }
   * 
   * USE CASES:
   * - Before navigating to module (prevent URL manipulation)
   * - Showing/hiding module features
   * - Admin panel - checking permissions
   * 
   * SECURITY NOTE:
   * This is a CLIENT-SIDE check for UX only!
   * Backend MUST validate all requests regardless of this check.
   * Never trust client-side permission checks for security.
   * 
   * @param moduleId - Unique identifier of the module (e.g., 'rxasset')
   * @returns Promise<ModuleAccessResponse> Access status and metadata
   * @throws Error if API call fails
   * 
   * @example
   * ```ts
   * // Before navigating to module dashboard
   * const access = await moduleService.checkModuleAccess('rxplan');
   * if (access.hasAccess) {
   *   navigate('/rxplan/dashboard');
   * } else {
   *   showError(access.reason || 'Access denied');
   * }
   * ```
   */
  async checkModuleAccess(moduleId: string): Promise<ModuleAccessResponse> {
    if (this.USE_API) {
      try {
        console.log(`[ModuleService] Checking access for module: ${moduleId}`);
        const response = await ApiClient.get<ModuleAccessResponse>(
          `${this.baseEndpoint}/${moduleId}/access`
        );
        return response.data ?? {
          hasAccess: false,
          moduleId,
          reason: 'Invalid response from server',
        };
      } catch (error) {
        console.error(`[ModuleService] Access check failed for ${moduleId}:`, error);
        // Deny access on error (fail secure)
        return {
          hasAccess: false,
          moduleId,
          reason: 'Unable to verify access. Please try again.',
        };
      }
    } else {
      // Development mode: Check against static data
      const modules = this.getStaticModules();
      const module = modules.find((m) => m.id === moduleId);
      return {
        hasAccess: module?.status === 'active',
        moduleId,
        reason: module?.status !== 'active' ? 'Module not subscribed' : undefined,
      };
    }
  }

  /**
   * Get a specific module by ID
   * 
   * @param moduleId - Module identifier
   * @returns Promise<Module> Module data
   * @throws Error if module not found
   */
  async getModuleById(moduleId: string): Promise<Module> {
    if (this.USE_API) {
      try {
        const response = await ApiClient.get<Module>(`${this.baseEndpoint}/${moduleId}`);
        if (!response.data) {
          throw new Error(`Module ${moduleId} not found`);
        }
        return response.data;
      } catch (error) {
        console.error(`[ModuleService] Failed to fetch module ${moduleId}:`, error);
        throw new Error(`Module ${moduleId} not found`);
      }
    } else {
      const modules = this.getStaticModules();
      const module = modules.find((m) => m.id === moduleId);
      if (!module) {
        throw new Error(`Module ${moduleId} not found`);
      }
      return module;
    }
  }

  /**
   * ========================================================================
   * ðŸ”§ STATIC MODULE DATA (HARDCODED - TEMPORARY)
   * ========================================================================
   * 
   * This method returns hardcoded modules for development.
   * 
   * âš ï¸ REMOVE THIS WHEN BACKEND API IS READY âš ï¸
   * 
   * These modules are used when:
   * 1. USE_API = false (development mode)
   * 2. API call fails (fallback for resilience)
   * 
   * IMPORTANT NOTES:
   * - This is NOT how production will work
   * - In production, backend returns ONLY subscribed modules per client
   * - Currently shows ALL modules (not filtered by subscription)
   * - Status 'active'/'inactive' is temporary - backend will handle this
   * 
   * MODULE COLORS:
   * - RxPlan:      #0d9488 (Teal)
   * - RxAsset:     #22aff5 (Sky Blue) - PRIMARY
   * - RxSimulate:  #7c3aed (Purple)
   * - RxOrder:     #ea580c (Orange)
   * - RxDetect:    #e11d48 (Rose)
   * - RxUse:       #d97706 (Amber)
   * - RxIntegrate: #4f46e5 (Indigo)
   * - RxAdmin:     #475569 (Slate)
   * - RxCatalog:   #059669 (Emerald)
   * 
   * ========================================================================
   */
  private getStaticModules(): Module[] {
    console.log('[ModuleService] ðŸš¨ Using HARDCODED modules (temporary)');
    console.log('[ModuleService] Remove this when backend API is ready!');
    
    return [
      {
        id: 'rxplan',
        name: 'RxPlan',
        description: 'Strategic planning and resource allocation for optimal pharmaceutical operations',
        route: '/rxplan/dashboard',
        icon: 'plan',
        color: '#0d9488', // Teal
        status: 'inactive' as ModuleStatus,
        displayOrder: 1,
      },
      {
        id: 'rxasset',
        name: 'RxAsset',
        description: 'Comprehensive asset tracking and management system for medical equipment',
        route: '/rxasset/dashboard',
        icon: 'asset',
        color: '#22aff5', // Sky Blue (PRIMARY MODULE)
        status: 'active' as ModuleStatus,
        displayOrder: 2,
      },
      {
        id: 'rxsimulate',
        name: 'RxSimulate',
        description: 'Advanced simulation tools for workflow optimization and scenario planning',
        route: '/rxsimulate/dashboard',
        icon: 'simulate',
        color: '#475569', // Slate
        status: 'inactive' as ModuleStatus,
        displayOrder: 3,
      },
      {
        id: 'rxorder',
        name: 'RxOrder',
        description: 'Streamlined ordering system for medications and medical supplies',
        route: '/rxorder/dashboard',
        icon: 'order',
        color: '#ea580c', // Orange
        status: 'inactive' as ModuleStatus,
        displayOrder: 4,
      },
      {
        id: 'rxdetect',
        name: 'RxDetect',
        description: 'Intelligent detection and monitoring system for inventory anomalies',
        route: '/rxdetect/dashboard',
        icon: 'detect',
        color: '#e11d48', // Rose
        status: 'inactive' as ModuleStatus,
        displayOrder: 5,
      },
      {
        id: 'rxuse',
        name: 'RxUse',
        description: 'Usage analytics and tracking for informed decision-making',
        route: '/rxuse/dashboard',
        icon: 'use',
        color: '#d97706', // Amber
        status: 'inactive' as ModuleStatus,
        displayOrder: 6,
      },
      {
        id: 'rxintegrate',
        name: 'RxIntegrate',
        description: 'Seamless integration platform connecting all your healthcare systems',
        route: '/rxintegrate/dashboard',
        icon: 'integrate',
        color: '#4f46e5', // Indigo
        status: 'inactive' as ModuleStatus,
        displayOrder: 7,
      },
      {
        id: 'rxadmin',
        name: 'RxAdmin',
        description: 'Administrative tools for user management, settings, and system configuration',
        route: '/admin/clientmanagement',
        icon: 'admin',
        color: '#7c3aed', // Purple
        status: 'active' as ModuleStatus,
        displayOrder: 8,
        requiredRole: 'admin',
      },
      {
        id: 'rxcatalog',
        name: 'RxCatalog',
        description: 'Centralized catalog for medications, equipment, and supply management',
        route: '/rxcatalog/dashboard',
        icon: 'catalog',
        color: '#059669', // Emerald
        status: 'active' as ModuleStatus,
        displayOrder: 9,
      },
    ];
  }

  /**
   * Get modules with automatic fallback
   * 
   * Convenience method that ensures modules are always returned.
   * Alias for getAvailableModules() - maintains backward compatibility.
   * 
   * @returns Promise<Module[]> Modules from API or static config
   */
  async getModulesWithFallback(): Promise<Module[]> {
    return this.getAvailableModules();
  }
}

/**
 * Export singleton instance
 * 
 * Why singleton?
 * - Ensures consistent state across the app
 * - Prevents multiple instances with different configs
 * - Easy to mock in tests
 * - Standard pattern for service layers
 */
export const moduleService = new ModuleService();

/**
 * ============================================================================
 * BACKEND INTEGRATION GUIDE (For Backend Team)
 * ============================================================================
 * 
 * When implementing the backend API, create these endpoints:
 * 
 * 1. GET /api/modules/available
 *    - Extract client_id from JWT token
 *    - Query client_subscriptions table
 *    - Return array of modules the client has access to
 *    - Include 'color' field for each module
 *    - Example response:
 *      [
 *        {
 *          id: "rxasset",
 *          name: "RxAsset",
 *          description: "...",
 *          route: "/rxasset/dashboard",
 *          icon: "asset",
 *          color: "#22aff5",
 *          status: "active",
 *          displayOrder: 2
 *        }
 *      ]
 * 
 * 2. GET /api/modules/:id/access
 *    - Extract client_id from JWT token
 *    - Check if module is in client's subscriptions
 *    - Return:
 *      {
 *        hasAccess: true/false,
 *        moduleId: "rxasset",
 *        reason: "Module not subscribed" (if false)
 *      }
 * 
 * 3. GET /api/modules/:id
 *    - Return single module details
 *    - Check access if needed
 * 
 * Database Schema Needed:
 * 
 * clients:
 *   - client_id (PK)
 *   - name
 *   - subdomain
 *   - created_at
 * 
 * modules:
 *   - module_id (PK)
 *   - name
 *   - description
 *   - route
 *   - icon
 *   - color (NEW - hex color code)
 *   - display_order
 * 
 * client_subscriptions:
 *   - client_id (FK)
 *   - module_id (FK)
 *   - status (active/inactive)
 *   - subscribed_at
 *   - expires_at (nullable)
 * 
 * ============================================================================
 */