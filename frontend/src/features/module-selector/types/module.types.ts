/**
 * Module Selector Type Definitions
 * 
 * Comprehensive type definitions for the module selector feature including:
 * - Module metadata and structure
 * - User access and permissions
 * - API responses
 * - Component props
 * 
 * @module types/module.types
 */

/**
 * Module Status
 * Represents the availability state of a module
 */
export enum ModuleStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  COMING_SOON = 'coming_soon',
  MAINTENANCE = 'maintenance',
}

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
  | 'risk'
  | 'admin'
  | 'catalog';

/**
 * Module Interface
 * 
 * Core module data structure containing all metadata
 * required to display and interact with a module.
 * 
 * @interface Module
 */
export interface Module {
  /** Unique identifier for the module */
  id: string;
  
  /** Display name of the module */
  name: string;
  
  /** Brief description of module functionality */
  description: string;
  
  /** Navigation route to module dashboard */
  route: string;
  
  /** Icon identifier for visual representation */
  icon: ModuleIconType;
  
  /** Current status of the module */
  status: ModuleStatus;
  
  /** Brand color for the module (hex format) */
  color: string;
  
  /** Whether user has access to this module */
  hasAccess?: boolean;
  
  /** Order for display in the grid (lower = higher priority) */
  displayOrder?: number;
  
  /** Optional metadata */
  metadata?: ModuleMetadata;
  
  /** Required role to access this module (e.g., 'admin') */
  requiredRole?: 'admin' | 'director';
}

/**
 * Module Color Palette
 * Centralized color definitions for all modules
 */
export const MODULE_COLORS: Record<string, string> = {
  rxplan: '#0d9488',      // Teal - Strategic planning
  rxasset: '#22aff5',     // Sky Blue - Asset management (PRIMARY)
  rxsimulate: '#7c3aed',  // Purple - Simulation/modeling
  rxorder: '#ea580c',     // Orange - Ordering system
  rxdetect: '#e11d48',    // Rose - Detection/monitoring
  rxuse: '#d97706',       // Amber - Usage analytics
  rxintegrate: '#4f46e5', // Indigo - Integration platform
  rxadmin: '#475569',     // Slate - Administration
  rxcatalog: '#059669',   // Emerald - Catalog management
};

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
 * Module Access Response
 * 
 * Response structure from access check API endpoint
 */
export interface ModuleAccessResponse {
  /** Whether user has access to the module */
  hasAccess: boolean;
  
  /** Module identifier */
  moduleId: string;
  
  /** Reason for access denial (if applicable) */
  reason?: string;
  
  /** Required permissions */
  requiredPermissions?: string[];
  
  /** User's current permissions */
  userPermissions?: string[];
}

/**
 * Module Grid Props
 * Props for the module grid component
 */
export interface ModuleGridProps {
  /** Array of modules to display */
  modules: Module[];
  
  /** Callback when a module is selected */
  onModuleClick: (module: Module) => void;
  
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
}

/**
 * Module Card Props
 * Props for individual module card component
 */
export interface ModuleCardProps {
  /** Module data to display */
  module: Module;
  
  /** Click handler */
  onClick: (module: Module) => void;
  
  /** Optional disabled state */
  disabled?: boolean;
  
  /** Whether this is the last visited module */
  isLastVisited?: boolean;
  
  /** Whether to show quick stats */
  showStats?: boolean;
}

/**
 * Module Landing State
 * Local state management for the landing page
 */
export interface ModuleLandingState {
  /** Available modules */
  modules: Module[];
  
  /** Loading state */
  isLoading: boolean;
  
  /** Error message if any */
  error: string | null;
  
  /** User email for display */
  userEmail: string;
  
  /** Last visited module ID */
  lastVisitedId: string | null;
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
  
  /** User roles */
  roles?: string[];
  
  /** User's role */
  role?: string;
  
  /** Organization name */
  organization?: string;
  
  /** Token expiration timestamp */
  exp?: number;
}

/**
 * PLACEHOLDER: Quick Stats Configuration
 * 
 * TODO: Remove or implement based on team decision
 * To remove: Delete this interface and related code in ModuleCard
 */
export interface ModuleStats {
  /** Display label for the stat */
  label: string;
  
  /** Whether to highlight this stat (e.g., pending items) */
  highlight: boolean;
}

/**
 * Notification Item
 * Structure for notification dropdown items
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