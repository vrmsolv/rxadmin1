/**
 * License Service
 * 
 * Service layer for license-related API operations.
 * 
 * Location: src/features/license/services/licenseService.ts
 * 
 * ============================================================================
 * PURPOSE
 * ============================================================================
 * Provides methods to:
 * - Fetch all module licenses for the current user
 * - Check if a specific module is licensed
 * 
 * ============================================================================
 * API ENDPOINTS
 * ============================================================================
 * GET /api/modules
 *   Response: { modules: { "RxAsset": true, "RxAdmin": false, ... } }
 * 
 * GET /api/modules/{module_name}
 *   Response: { module: "RxAsset", licensed: true }
 * 
 * ============================================================================
 * BACKEND BEHAVIOR
 * ============================================================================
 * The backend checks licenses in this order:
 * 1. User-level licenses (user_module_licenses table)
 * 2. Client-level licenses (client_modules table) - fallback
 * 
 * Time-bound licensing is enforced:
 * - license_startdate / license_enddate are checked
 * - Expired licenses return false
 * 
 * @module services/licenseService
 */

import { ApiClient } from './client';

// ============================================================================
// TYPES
// ============================================================================

/**
 * License map returned from API
 * Key: module name (e.g., "RxAsset")
 * Value: boolean (true = licensed)
 */
export type LicenseMap = Record<string, boolean>;

/**
 * Response from GET /api/modules
 *
 * Matches BE Pydantic model: ModulesResponse
 * @see Backend/modules/licensing/schemas/license_schemas.py
 */
export interface ModulesResponse {
  success: boolean;
  modules: LicenseMap;
}

/**
 * Response from GET /api/modules/{name}
 *
 * Matches BE Pydantic model: ModuleCheckResponse
 * @see Backend/modules/licensing/schemas/license_schemas.py
 */
export interface ModuleCheckResponse {
  success: boolean;
  module: string;
  licensed: boolean;
}

/**
 * Result wrapper for service methods
 */
export interface LicenseResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

// ============================================================================
// SERVICE CLASS
// ============================================================================

class LicenseService {
  private readonly baseEndpoint = '/modules';

  /**
   * Fetch all module licenses for the current user
   * 
   * @returns LicenseMap with module names as keys and licensed status as values
   * 
   * @example
   * ```ts
   * const result = await licenseService.getModuleLicenses();
   * if (result.success) {
   *   console.log(result.data); // { RxAsset: true, RxAdmin: false, ... }
   * }
   * ```
   */
  async getModuleLicenses(): Promise<LicenseResult<LicenseMap>> {
    try {
      const response = await ApiClient.get<ModulesResponse & { success?: boolean }>(this.baseEndpoint);

      // Check for API-level success flag (standardized format)
      if (response.success === false) {
        return {
          success: false,
          error: (response as any).error || 'Request failed',
        };
      }

      // Handle different response structures from ApiClient
      // ApiClient may return { data: { modules: {...} } } or { modules: {...} } directly
      let modules: LicenseMap | undefined;

      if (response.data?.modules) {
        // Standard wrapped response: { data: { modules: {...} } }
        modules = response.data.modules;
      } else if ((response as unknown as ModulesResponse)?.modules) {
        // Direct response: { modules: {...} }
        modules = (response as unknown as ModulesResponse).modules;
      }

      if (!modules) {
        console.warn('[LicenseService] Invalid response format:', response);
        return {
          success: false,
          error: 'Invalid response from server',
        };
      }

      return {
        success: true,
        data: modules,
      };
    } catch (error) {
      console.error('[LicenseService] Failed to fetch licenses:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch licenses',
      };
    }
  }

  /**
   * Check if a specific module is licensed
   * 
   * @param moduleName - Name of the module (e.g., "RxAsset")
   * @returns boolean indicating if module is licensed
   * 
   * @example
   * ```ts
   * const result = await licenseService.checkModuleLicense('RxAsset');
   * if (result.success && result.data) {
   *   // Module is licensed
   * }
   * ```
   */
  async checkModuleLicense(moduleName: string): Promise<LicenseResult<boolean>> {
    try {
      const response = await ApiClient.get<ModuleCheckResponse & { success?: boolean }>(
        `${this.baseEndpoint}/${moduleName}`
      );

      // Check for API-level success flag (standardized format)
      if (response.success === false) {
        return {
          success: false,
          error: (response as any).error || 'Request failed',
        };
      }

      // Handle response - ApiClient may return wrapped or direct format
      const licensed = response.data?.licensed ?? (response as unknown as ModuleCheckResponse)?.licensed;

      if (licensed === undefined) {
        return {
          success: false,
          error: 'Invalid response from server',
        };
      }

      return {
        success: true,
        data: licensed,
      };
    } catch (error) {
      console.error(`[LicenseService] Failed to check license for ${moduleName}:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to check license',
      };
    }
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

export const licenseService = new LicenseService();