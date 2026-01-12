/**
 * Module Selector Type Definitions
 * 
 * ============================================================================
 * ACCESS CONTROL ARCHITECTURE
 * ============================================================================
 * 
 * | Layer    | Source              | Controls              |
 * |----------|---------------------|-----------------------|
 * | License  | Backend /api/modules| Card visual (active/locked) |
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
export type LockReason = 'license' | 'role';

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

  /** Module status from API */
  status?: 'active' | 'inactive' | 'maintenance'; 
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
 * 1. Add GET /api/modules/{name}/stats endpoint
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
 * 2. Add GET /api/notifications endpoint
 * 3. Create notificationService.ts
 * 4. Implement real-time updates (polling or WebSocket)
 *
 * @see ModuleLanding.tsx notifications dropdown
 */
export interface NotificationItem {
  /** Unique identifier */
  id: string | number;

  /** Notification title */
  title: string;

  /** Notification message/description */
  message: string;

  /** Time ago string (e.g., "5m ago") */
  time: string;

  /** Whether notification is unread */
  unread: boolean;
}