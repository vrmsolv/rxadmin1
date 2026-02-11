/**
 * License Service
 *
 * Service layer for license-related API operations.
 *
 * ============================================================================
 * API ENDPOINTS (New Format)
 * ============================================================================
 * GET /core-api/v1/modules?facility_id={id}
 *   Response: { modules: [{ module_id, module_name, ..., license: {...} }] }
 *
 * GET /core-api/v1/modules/{module_name}/access?facility_id={id}
 *   Response: { module, has_access, reason, license_type, is_facility_specific }
 *
 * GET /core-api/v1/modules/legacy
 *   Response: { modules: { "rxasset": true, ... } }  (backward compatible)
 *
 * @see Module_Landing_Todo.md for full API documentation
 * @see module.types.ts for type definitions
 * @module services/licenseService
 */

import { ApiClient } from './client';
import type { ApiModuleResponse } from '../types/module.types';

// ============================================================================
// TYPES
// ============================================================================

/**
 * Legacy license map (backward compatible)
 */
export type LicenseMap = Record<string, boolean>;

/**
 * Legacy response from GET /core-api/v1/modules/legacy
 */
export interface LegacyModulesResponse {
  success: boolean;
  modules: LicenseMap;
}

/**
 * Response from GET /core-api/v1/modules (new format)
 */
export interface ModulesResponse {
  success: boolean;
  modules: ApiModuleResponse[];
}

/**
 * Response from GET /core-api/v1/modules/{name}
 */
export interface ModuleCheckResponse {
  success: boolean;
  module: string;
  licensed: boolean;
}

/**
 * Response from GET /core-api/v1/modules/{name}/access
 */
export interface ModuleAccessResponse {
  success: boolean;
  module: string;
  has_access: boolean;
  reason: string | null;
  license_type: string | null;
  is_facility_specific: boolean | null;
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
   * Fetch all modules with full license info (NEW API)
   *
   * @param facilityId - Optional facility ID for facility-specific licenses
   * @returns Array of modules with license data
   *
   * @example
   * ```ts
   * const result = await licenseService.getModulesWithLicenses(1);
   * if (result.success) {
   *   result.data.forEach(m => console.log(m.module_name, m.license?.license_status));
   * }
   * ```
   */
  async getModulesWithLicenses(facilityId?: number): Promise<LicenseResult<ApiModuleResponse[]>> {
    try {
      const endpoint = facilityId
        ? `${this.baseEndpoint}?facility_id=${facilityId}`
        : this.baseEndpoint;

      const response = await ApiClient.get<ModulesResponse>(endpoint);

      // Check for API-level success flag
      if (response.success === false) {
        return {
          success: false,
          error: (response as any).error || 'Request failed',
        };
      }

      // Handle different response structures from ApiClient
      let modules: ApiModuleResponse[] | undefined;

      if (response.data?.modules) {
        modules = response.data.modules;
      } else if ((response as unknown as ModulesResponse)?.modules) {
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
      console.error('[LicenseService] Failed to fetch modules:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch modules',
      };
    }
  }

  /**
   * Check detailed access for a specific module (NEW API)
   *
   * @param moduleName - Module name (e.g., "rxasset")
   * @param facilityId - Optional facility ID
   * @returns Access status with detailed reason if denied
   *
   * @example
   * ```ts
   * const result = await licenseService.checkModuleAccess('rxasset', 1);
   * if (!result.data?.has_access) {
   *   console.log('Denied:', result.data?.reason); // 'maintenance', 'expired', etc.
   * }
   * ```
   */
  async checkModuleAccess(
    moduleName: string,
    facilityId?: number
  ): Promise<LicenseResult<ModuleAccessResponse>> {
    try {
      const endpoint = facilityId
        ? `${this.baseEndpoint}/${moduleName}/access?facility_id=${facilityId}`
        : `${this.baseEndpoint}/${moduleName}/access`;

      const response = await ApiClient.get<ModuleAccessResponse>(endpoint);

      if (response.success === false) {
        return {
          success: false,
          error: (response as any).error || 'Request failed',
        };
      }

      const data = response.data || (response as unknown as ModuleAccessResponse);

      return {
        success: true,
        data: {
          success: true,
          module: data.module,
          has_access: data.has_access,
          reason: data.reason,
          license_type: data.license_type,
          is_facility_specific: data.is_facility_specific,
        },
      };
    } catch (error) {
      console.error(`[LicenseService] Failed to check access for ${moduleName}:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to check access',
      };
    }
  }

  // ============================================================================
  // LEGACY METHODS (Backward Compatible)
  // ============================================================================

  /**
   * Fetch all module licenses for the current user (LEGACY)
   *
   * @deprecated Use getModulesWithLicenses() for full module data
   * @returns LicenseMap with module names as keys and licensed status as values
   */
  async getModuleLicenses(): Promise<LicenseResult<LicenseMap>> {
    try {
      const response = await ApiClient.get<LegacyModulesResponse>(`${this.baseEndpoint}/legacy`);

      if (response.success === false) {
        return {
          success: false,
          error: (response as any).error || 'Request failed',
        };
      }

      let modules: LicenseMap | undefined;

      if (response.data?.modules) {
        modules = response.data.modules;
      } else if ((response as unknown as LegacyModulesResponse)?.modules) {
        modules = (response as unknown as LegacyModulesResponse).modules;
      }

      if (!modules) {
        console.warn('[LicenseService] Invalid legacy response format:', response);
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
   * Check if a specific module is licensed (LEGACY)
   *
   * @deprecated Use checkModuleAccess() for detailed status
   * @param moduleName - Name of the module (e.g., "rxasset")
   * @returns boolean indicating if module is licensed
   */
  async checkModuleLicense(moduleName: string): Promise<LicenseResult<boolean>> {
    try {
      const response = await ApiClient.get<ModuleCheckResponse>(
        `${this.baseEndpoint}/${moduleName}`
      );

      if (response.success === false) {
        return {
          success: false,
          error: (response as any).error || 'Request failed',
        };
      }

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
