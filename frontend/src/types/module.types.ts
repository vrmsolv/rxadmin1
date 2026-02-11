/**
 * Module Selector Type Definitions
 * 
 * ============================================================================
 * ACCESS CONTROL ARCHITECTURE
 * ============================================================================
 * 
 * | Layer    | Source              | Controls              |
 * |----------|---------------------|-----------------------|
 * | License  | Backend /core-api/v1/modules| Card visual (active/locked) |
 * | Role     | requiredRole prop   | Navigation (toast if denied) |
 * 
 * Access Decision:
 * 1. License check → Determines visual state (grayed vs colored)
 * 2. Role check → Determines if navigation allowed (on click)
 * 
 * All cards are CLICKABLE - locked cards show toast on click.
 * 
 * @module types/module.types
 */

/**
 * Module Icon Type
 * Supported icon identifiers for module cards
 */
export type ModuleIconType =
  | 'plan'
  | 'asset'
  | 'simulate'
  | 'order'
  | 'detect'
  | 'use'
  | 'integrate'
  | 'admin'
  | 'catalog';

/**
 * Required Role Type
 * Roles that can be required for module access (in addition to license)
 */
export type RequiredRole = 'admin' | 'director';

/**
 * Lock Reason Type
 * Reasons why a module might be locked/inaccessible
 */
export type LockReason = 'no_license' | 'expired' | 'suspended' | 'cancelled' | 'maintenance' | 'role';

/**
 * License Status Type
 * Status of a user's license for a module
 *
 * @see MODULE_LICENSING_DATABASE_CHANGES.md for full details
 */
export type LicenseStatus = 'active' | 'expired' | 'suspended' | 'cancelled';

/**
 * License Type
 * Type of license access
 */
export type LicenseType = 'Full' | 'ReadOnly';

/**
 * License Interface
 * License information from the license_allocation table
 */
export interface License {
  /** License ID */
  license_id: number;

  /** Type of license (Full or ReadOnly) */
  license_type: LicenseType;

  /** Current status of the license */
  license_status: LicenseStatus;

  /** Whether license is facility-specific (true) or org-wide (false) */
  is_facility_specific: boolean;

  /** License expiration date (ISO string) */
  expires_at: string;
}

/**
 * Module State Type
 * Computed state for rendering module cards
 */
export type ModuleState =
  | 'licensed'      // Active license, can access
  | 'no_license'    // No license assigned
  | 'expired'       // License expired
  | 'suspended'     // License suspended
  | 'cancelled'     // License cancelled
  | 'maintenance';  // Module under maintenance (global)

/**
 * Module Interface
 * 
 * Core module data structure containing metadata for display.
 * Access control is determined by LicenseContext.
 */
export interface Module {
  /** Unique identifier for the module (e.g., 'rxasset') */
  id: string;
  
  /** Display name of the module (e.g., 'RxAsset') */
  name: string;
  
  /** Brief description of module functionality */
  description: string;
  
  /** Navigation route to module dashboard */
  route: string;
  
  /** Icon identifier for visual representation */
  icon: ModuleIconType;
  
  /** Brand color for the module (hex format) */
  color: string;
  
  /** Order for display in the grid (lower = higher priority) */
  displayOrder?: number;
  
  /** 
   * Required role to access this module (in addition to license)
   * 
   * Example: RxAdmin requires both:
   * - License for RxAdmin (from API)
   * - User role === 'admin'
   */
  requiredRole?: RequiredRole;
  
  /** Optional metadata */
  metadata?: ModuleMetadata;

  /** Module status from API (global is_active flag) */
  is_active?: boolean;

  /** License information (from new API) */
  license?: License | null;
}

/**
 * Module Metadata
 * Additional information about a module
 */
export interface ModuleMetadata {
  /** Version of the module */
  version?: string;
  
  /** Last updated timestamp */
  lastUpdated?: string;
  
  /** Feature flags for the module */
  features?: string[];
  
  /** Beta/experimental flag */
  isBeta?: boolean;
}

/**
 * Module Color Palette
 * Centralized color definitions for all modules
 */
export const MODULE_COLORS: Record<string, string> = {
  rxplan: '#0d9488',      // Teal
  rxasset: '#22aff5',     // Sky Blue (PRIMARY)
  rxsimulate: '#475569',  // Slate
  rxorder: '#ea580c',     // Orange
  rxdetect: '#e11d48',    // Rose
  rxuse: '#d97706',       // Amber
  rxintegrate: '#4f46e5', // Indigo
  rxadmin: '#7c3aed',     // Purple
  rxcatalog: '#059669',   // Emerald
};

/**
 * Module Grid Props
 * Props for the module grid component
 */
export interface ModuleGridProps {
  /** Array of modules to display */
  modules: Module[];

  /** Callback when a module is selected (fires for ALL cards, including locked) */
  onModuleClick: (module: Module, isLicensed: boolean, hasRoleAccess: boolean) => void;

  /** Optional loading state */
  isLoading?: boolean;

  /** Optional error message */
  error?: string | null;

  /** Optional retry callback */
  onRetry?: () => void;

  /** ID of last visited module */
  lastVisitedId?: string;

  /** Whether to show quick stats on cards */
  showStats?: boolean;

  /** Function to check if module is licensed */
  checkLicense?: (moduleName: string) => boolean;

  /** Function to check if user has role access */
  checkRoleAccess?: (requiredRole: string) => boolean;

  /** Function to get badge count for a module (e.g., pending users for RxAdmin) */
  getBadgeCount?: (moduleName: string) => number;

  /** Function to get detailed module state (maintenance, expired, etc.) */
  getModuleState?: (moduleName: string) => ModuleState;
}

/**
 * Module Card Props
 * Props for individual module card component
 */
export interface ModuleCardProps {
  /** Module data to display */
  module: Module;
  
  /** Click handler (fires for ALL cards, including locked) */
  onClick: (module: Module, isLicensed: boolean, hasRoleAccess: boolean) => void;
  
  /** Whether this is the last visited module */
  isLastVisited?: boolean;
  
  /** Whether to show quick stats */
  showStats?: boolean;
  
  /** Whether user has license for this module */
  isLicensed?: boolean;
  
  /** Whether user has required role for this module */
  hasRoleAccess?: boolean;
}

/**
 * Module Access Response
 * Response structure from access check API endpoint
 */
export interface ModuleAccessResponse {
  /** Whether user has access to the module */
  hasAccess: boolean;

  /** Module identifier */
  moduleId: string;

  /** Reason for access denial (if applicable) */
  reason?: string;
}

/**
 * API Module Response
 * Response structure from GET /core-api/v1/modules endpoint (new format)
 *
 * @see Module_Landing_Todo.md for full API shape documentation
 */
export interface ApiModuleResponse {
  /** Module ID from database */
  module_id: number;

  /** Module name (e.g., 'rxasset') */
  module_name: string;

  /** Display name (e.g., 'RxAsset') */
  display_name: string;

  /** Module description */
  description: string;

  /** Icon key for frontend lookup */
  icon: string;

  /** Color key for frontend lookup */
  color: string;

  /** Display order on landing page */
  display_order: number;

  /** Global active flag (false = maintenance for ALL clients) */
  is_active: boolean;

  /** User's license for this module (null if no license) */
  license: License | null;
}

/**
 * Modules API Response
 * Response wrapper from GET /core-api/v1/modules endpoint
 */
export interface ModulesApiResponse {
  modules: ApiModuleResponse[];
}

/**
 * Get Module State
 * Utility function to compute module state for rendering
 *
 * @param module - Module with license info
 * @returns ModuleState for rendering
 */
export function getModuleState(module: { is_active?: boolean; license?: License | null }): ModuleState {
  // 1. Check global maintenance
  if (module.is_active === false) {
    return 'maintenance';
  }

  // 2. No license
  if (!module.license) {
    return 'no_license';
  }

  // 3. Check license status
  switch (module.license.license_status) {
    case 'active':
      return 'licensed';
    case 'expired':
      return 'expired';
    case 'suspended':
      return 'suspended';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'no_license';
  }
}

/**
 * User Info
 * Decoded JWT token payload structure
 */
export interface UserInfo {
  /** User's email address */
  email: string;
  
  /** User's unique identifier */
  userId: string;
  
  /** User's full name */
  name?: string;
  
  /** User's first name */
  firstName?: string;
  
  /** User's last name */
  lastName?: string;
  
  /** User's role */
  role?: string;
  
  /** Organization/client ID */
  client_id?: string;
  
  /** Token expiration timestamp */
  exp?: number;
}

/**
 * Quick Stats Configuration
 *
 * Used by ModuleCard to display per-module statistics.
 * Currently shows placeholder text ("No data yet").
 *
 * FUTURE IMPLEMENTATION:
 * When backend stats API is ready:
 * 1. Add GET /core-api/v1/modules/{name}/stats endpoint
 * 2. Create statsService.ts to fetch real data
 * 3. Pass stats via ModuleCard props or fetch in component
 *
 * @see ModuleCard.tsx STATS_PLACEHOLDER constant
 * @see ModuleLanding.tsx showStats flag
 */
export interface ModuleStats {
  /** Display label for the stat (e.g., "12 pending requests") */
  label: string;

  /** Whether to highlight this stat (visual emphasis) */
  highlight: boolean;
}

/**
 * Notification Item
 *
 * Structure for notification dropdown items.
 * Currently notifications show "Coming Soon" empty state.
 *
 * FUTURE IMPLEMENTATION:
 * When backend notification API is ready:
 * 1. Create notifications table in database
 * 2. Add GET /core-api/v1/notifications endpoint
 * 3. Create notificationService.ts
 * 4. Implement real-time updates (polling or WebSocket)
 *
 * @see ModuleLanding.tsx notifications dropdown
 * @see Module_Landing_Todo.md UI-2 section
 */
export interface NotificationItem {
  /** Unique identifier */
  id: string | number;

  /** Notification type */
  type: 'license_expiring' | 'license_expired' | 'system' | 'info';

  /** Module name (for license notifications) */
  module_name?: string;

  /** Notification message */
  message: string;

  /** Severity level */
  severity: 'info' | 'warning' | 'error';

  /** Days remaining (for expiring licenses) */
  days_remaining?: number;

  /** When notification was created */
  created_at: string;

  /** Whether notification is unread */
  unread?: boolean;
}

/**
 * Toast Messages
 * Centralized toast message templates for module access denial
 *
 * @see Module_Landing_Todo.md for message spec
 */
export const TOAST_MESSAGES = {
  no_license: (moduleName: string) =>
    `License Required: Contact your administrator to request access to ${moduleName}.`,

  expired: (moduleName: string) =>
    `License Expired: Your ${moduleName} license has expired. Contact your administrator.`,

  suspended: (moduleName: string) =>
    `Access Suspended: Your access to ${moduleName} has been suspended. Contact your administrator.`,

  cancelled: (moduleName: string) =>
    `License Cancelled: Your ${moduleName} license has been cancelled. Contact your administrator.`,

  maintenance: (moduleName: string) =>
    `${moduleName} is currently under maintenance. Please try again later.`,

  no_role: (moduleName: string) =>
    `Access Denied: ${moduleName} requires admin privileges. Please contact your administrator.`,
} as const;