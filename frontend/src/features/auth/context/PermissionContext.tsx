/**
 * Permission Context
 * Manages authorization state and provides permission utilities
 * 
 * Location: src/features/auth/context/PermissionContext.tsx
 * 
 * ============================================================================
 * PURPOSE
 * ============================================================================
 * While AuthContext answers "WHO is this user?", PermissionContext answers
 * "WHAT can this user do?". This separation keeps concerns clean and allows
 * for granular permission management.
 * 
 * ============================================================================
 * IMPLEMENTATION PHASES
 * ============================================================================
 * **Phase 1 (Current - Option A):**
 * - Uses role from AuthContext for permission defaults
 * - Calls existing checkAssetPermission API for facility-specific asset add
 * - Role-based defaults for all other permissions
 * 
 * **Phase 2 (Future - Option B):**
 * - Backend provides GET /api/user/permissions endpoint
 * - Full facility-level granularity for all permissions
 * - Replace role defaults with actual API response
 * 
 * ============================================================================
 * USAGE
 * ============================================================================
 * ```tsx
 * import { usePermissions } from '@/features/auth/context/PermissionContext';
 * 
 * const MyComponent = () => {
 *   const { canAddAsset, canTransfer, checkFacilityPermission } = usePermissions();
 *   
 *   return (
 *     <button disabled={!canAddAsset} title={!canAddAsset ? "Contact Director for access" : ""}>
 *       Add Asset
 *     </button>
 *   );
 * };
 * ```
 * 
 * ============================================================================
 * PERMISSION DENIED UX
 * ============================================================================
 * Components should show disabled state with tooltip for denied permissions,
 * NOT hide the element entirely. This helps users understand what's available.
 * 
 * @module features/auth/context/PermissionContext
 */

import React, { 
  createContext, 
  useContext, 
  useState, 
  useEffect, 
  useCallback, 
  useMemo 
} from 'react';
import { useAuth } from './AuthContext';
import { AssetService } from '../../../modules/RxAsset/services/assetService';

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

/**
 * Facility-level permissions
 * These can vary per facility for managers
 */
export interface FacilityPermissions {
  can_asset_add: boolean;
  can_asset_approve: boolean;
  can_transfer: boolean;
  can_archive: boolean;
}

/**
 * Global permissions (not facility-specific)
 * Based on user role
 */
export interface GlobalPermissions {
  // Asset permissions
  can_view_assets: boolean;
  can_add_asset: boolean;
  can_edit_asset: boolean;
  can_archive_initiate: boolean;
  can_archive_approve: boolean;
  can_approve_asset: boolean;
  can_transfer_initiate: boolean;
  can_transfer_approve: boolean;
  can_view_asset_history: boolean;
  
  // Work order permissions
  can_view_all_work_orders: boolean;
  can_view_assigned_work_orders: boolean;
  can_create_work_order: boolean;
  can_edit_work_order: boolean;
  can_edit_closed_work_order: boolean;
  can_assign_work_order: boolean;
  can_modify_parts: boolean;
  can_lock_work_order: boolean;
  can_close_work_order: boolean;
  
  // Purchase permissions
  can_view_purchase_requests: boolean;
  can_create_purchase_request: boolean;
  can_approve_purchase_request: boolean;
  can_update_purchase_status: boolean;
  
  // User/facility management
  can_manage_facility_access: boolean;
  can_assign_roles: boolean;
  can_view_users: boolean;
  can_create_users: boolean;
  can_enable_disable_users: boolean;
}

/**
 * Complete permission state
 */
export interface PermissionState {
  /** Facility-specific permissions (keyed by facility_id) */
  facilities: Record<string, FacilityPermissions>;
  
  /** Global permissions based on role */
  global: GlobalPermissions;
  
  /** Loading state for async permission checks */
  loading: boolean;
  
  /** Error message if permission fetch failed */
  error: string | null;
  
  /** Whether permissions have been initialized */
  initialized: boolean;
}

/**
 * Permission context value with state and helper functions
 */
export interface PermissionContextType extends PermissionState {
  // ===== ASSET PERMISSIONS =====
  /** Can user view assets (all roles except none) */
  canViewAssets: boolean;
  /** Can user add assets (checks facility if provided) */
  canAddAsset: boolean;
  /** Can user edit assets */
  canEditAsset: boolean;
  /** Can user initiate archive requests */
  canArchiveInitiate: boolean;
  /** Can user approve archive requests */
  canArchiveApprove: boolean;
  /** Can user approve assets */
  canApproveAsset: boolean;
  /** Can user initiate transfers */
  canTransferInitiate: boolean;
  /** Can user approve transfers */
  canTransferApprove: boolean;
  /** Can user view asset history */
  canViewAssetHistory: boolean;
  
  // ===== WORK ORDER PERMISSIONS =====
  /** Can user view all work orders */
  canViewAllWorkOrders: boolean;
  /** Can user view assigned work orders */
  canViewAssignedWorkOrders: boolean;
  /** Can user create work orders */
  canCreateWorkOrder: boolean;
  /** Can user edit work orders */
  canEditWorkOrder: boolean;
  /** Can user edit closed work orders */
  canEditClosedWorkOrder: boolean;
  /** Can user assign work orders */
  canAssignWorkOrder: boolean;
  /** Can user modify parts on work orders */
  canModifyParts: boolean;
  /** Can user lock work orders */
  canLockWorkOrder: boolean;
  /** Can user close work orders */
  canCloseWorkOrder: boolean;
  
  // ===== PURCHASE PERMISSIONS =====
  /** Can user view purchase requests */
  canViewPurchaseRequests: boolean;
  /** Can user create purchase requests */
  canCreatePurchaseRequest: boolean;
  /** Can user approve purchase requests */
  canApprovePurchaseRequest: boolean;
  /** Can user update purchase request status */
  canUpdatePurchaseStatus: boolean;
  
  // ===== ADMIN PERMISSIONS =====
  /** Can user manage facility access */
  canManageFacilityAccess: boolean;
  /** Can user assign/revoke roles */
  canAssignRoles: boolean;
  /** Can user view users list */
  canViewUsers: boolean;
  /** Can user create/invite users */
  canCreateUsers: boolean;
  /** Can user enable/disable users */
  canEnableDisableUsers: boolean;
  
  // ===== HELPER FUNCTIONS =====
  /**
   * Check facility-specific permission
   * @param facilityId - Facility to check
   * @param permission - Permission key to check
   * @returns boolean
   */
  checkFacilityPermission: (
    facilityId: string, 
    permission: keyof FacilityPermissions
  ) => boolean;
  
  /**
   * Check if user can add asset to specific facility
   * Makes API call if not cached
   * @param facilityId - Optional facility ID
   * @returns Promise<boolean>
   */
  checkCanAddAsset: (facilityId?: string) => Promise<boolean>;
  
  /**
   * Refresh all permissions from backend
   * Use after role change or facility assignment change
   */
  refreshPermissions: () => Promise<void>;
}

// ============================================================================
// DEFAULT PERMISSIONS BY ROLE
// ============================================================================

/**
 * Get default global permissions based on role
 * This is Option A implementation - role-based defaults
 * 
 * @param role - User role from AuthContext
 * @returns GlobalPermissions object
 */
const getDefaultPermissionsByRole = (role: string | null): GlobalPermissions => {
  // All permissions false by default
  const allFalse: GlobalPermissions = {
    can_view_assets: false,
    can_add_asset: false,
    can_edit_asset: false,
    can_archive_initiate: false,
    can_archive_approve: false,
    can_approve_asset: false,
    can_transfer_initiate: false,
    can_transfer_approve: false,
    can_view_asset_history: false,
    can_view_all_work_orders: false,
    can_view_assigned_work_orders: false,
    can_create_work_order: false,
    can_edit_work_order: false,
    can_edit_closed_work_order: false,
    can_assign_work_order: false,
    can_modify_parts: false,
    can_lock_work_order: false,
    can_close_work_order: false,
    can_view_purchase_requests: false,
    can_create_purchase_request: false,
    can_approve_purchase_request: false,
    can_update_purchase_status: false,
    can_manage_facility_access: false,
    can_assign_roles: false,
    can_view_users: false,
    can_create_users: false,
    can_enable_disable_users: false,
  };

  switch (role) {
    case 'director':
      return {
        ...allFalse,
        can_view_assets: true,
        can_add_asset: true,
        can_edit_asset: true,
        can_archive_initiate: true,
        can_archive_approve: true,
        can_approve_asset: true,
        can_transfer_initiate: true,
        can_transfer_approve: true,
        can_view_asset_history: true,
        can_view_all_work_orders: true,
        can_view_assigned_work_orders: true,
        can_create_work_order: true,
        can_edit_work_order: true,
        can_edit_closed_work_order: true,
        can_assign_work_order: true,
        can_modify_parts: true,
        can_lock_work_order: false, // Not in matrix
        can_close_work_order: false, // Not in matrix for director
        can_view_purchase_requests: true,
        can_create_purchase_request: true,
        can_approve_purchase_request: true,
        can_update_purchase_status: true,
        can_manage_facility_access: true,
        can_assign_roles: true,
        can_view_users: true,
        can_create_users: true,
        can_enable_disable_users: true,
      };

    case 'manager':
      return {
        ...allFalse,
        can_view_assets: true,
        can_add_asset: true,
        can_edit_asset: true,
        can_archive_initiate: true,
        can_archive_approve: true,
        can_approve_asset: true,
        can_transfer_initiate: true,
        can_transfer_approve: true,
        can_view_asset_history: true,
        can_view_all_work_orders: true,
        can_view_assigned_work_orders: true,
        can_create_work_order: true,
        can_edit_work_order: true,
        can_edit_closed_work_order: true,
        can_assign_work_order: true,
        can_modify_parts: true,
        can_lock_work_order: false,
        can_close_work_order: false,
        can_view_purchase_requests: true,
        can_create_purchase_request: true,
        can_approve_purchase_request: true,
        can_update_purchase_status: true,
        can_manage_facility_access: true,
        can_assign_roles: false,
        can_view_users: true,
        can_create_users: false,
        can_enable_disable_users: false,
      };

    case 'technician':
      return {
        ...allFalse,
        can_view_assets: true,
        can_add_asset: true,
        can_edit_asset: false,
        can_archive_initiate: false,
        can_archive_approve: false,
        can_approve_asset: false,
        can_transfer_initiate: false,
        can_transfer_approve: false,
        can_view_asset_history: true,
        can_view_all_work_orders: false,
        can_view_assigned_work_orders: true,
        can_create_work_order: true,
        can_edit_work_order: true,
        can_edit_closed_work_order: false,
        can_assign_work_order: false,
        can_modify_parts: true,
        can_lock_work_order: false,
        can_close_work_order: false,
        can_view_purchase_requests: false,
        can_create_purchase_request: false,
        can_approve_purchase_request: false,
        can_update_purchase_status: true,
        can_manage_facility_access: false,
        can_assign_roles: false,
        can_view_users: true,
        can_create_users: false,
        can_enable_disable_users: false,
      };

    case 'user':
      return {
        ...allFalse,
        can_view_assets: true,
        can_add_asset: false,
        can_edit_asset: false,
        can_archive_initiate: false,
        can_archive_approve: false,
        can_approve_asset: false,
        can_transfer_initiate: false,
        can_transfer_approve: false,
        can_view_asset_history: true,
        can_view_all_work_orders: false,
        can_view_assigned_work_orders: false,
        can_create_work_order: true,
        can_edit_work_order: false,
        can_edit_closed_work_order: false,
        can_assign_work_order: false,
        can_modify_parts: false,
        can_lock_work_order: false,
        can_close_work_order: false,
        can_view_purchase_requests: false,
        can_create_purchase_request: false,
        can_approve_purchase_request: false,
        can_update_purchase_status: false,
        can_manage_facility_access: false,
        can_assign_roles: false,
        can_view_users: false,
        can_create_users: false,
        can_enable_disable_users: false,
      };

    case 'purchaser':
      return {
        ...allFalse,
        can_view_assets: true,
        can_add_asset: false,
        can_edit_asset: false,
        can_archive_initiate: false,
        can_archive_approve: false,
        can_approve_asset: false,
        can_transfer_initiate: false,
        can_transfer_approve: false,
        can_view_asset_history: false,
        can_view_all_work_orders: false,
        can_view_assigned_work_orders: false,
        can_create_work_order: false,
        can_edit_work_order: false,
        can_edit_closed_work_order: false,
        can_assign_work_order: false,
        can_modify_parts: false,
        can_lock_work_order: false,
        can_close_work_order: false,
        can_view_purchase_requests: true,
        can_create_purchase_request: true,
        can_approve_purchase_request: false,
        can_update_purchase_status: true,
        can_manage_facility_access: false,
        can_assign_roles: false,
        can_view_users: false,
        can_create_users: false,
        can_enable_disable_users: false,
      };

    case 'admin':
      return {
        ...allFalse,
        can_view_assets: true,
        can_add_asset: true,
        can_edit_asset: false,
        can_archive_initiate: false,
        can_archive_approve: true,
        can_approve_asset: true,
        can_transfer_initiate: false,
        can_transfer_approve: false,
        can_view_asset_history: true,
        can_view_all_work_orders: false,
        can_view_assigned_work_orders: false,
        can_create_work_order: true,
        can_edit_work_order: false,
        can_edit_closed_work_order: false,
        can_assign_work_order: false,
        can_modify_parts: false,
        can_lock_work_order: false,
        can_close_work_order: true,
        can_view_purchase_requests: true,
        can_create_purchase_request: true,
        can_approve_purchase_request: false,
        can_update_purchase_status: true,
        can_manage_facility_access: false,
        can_assign_roles: true,
        can_view_users: true,
        can_create_users: true,
        can_enable_disable_users: true,
      };

    default:
      return allFalse;
  }
};

// ============================================================================
// INITIAL STATE
// ============================================================================

const initialState: PermissionState = {
  facilities: {},
  global: getDefaultPermissionsByRole(null),
  loading: true,
  error: null,
  initialized: false,
};

// ============================================================================
// CONTEXT
// ============================================================================

const PermissionContext = createContext<PermissionContextType | undefined>(undefined);

// ============================================================================
// PROVIDER COMPONENT
// ============================================================================

/**
 * PermissionProvider Component
 * 
 * Wraps application to provide permission state and helpers.
 * Must be nested inside AuthProvider.
 * 
 * @example
 * ```tsx
 * <AuthProvider>
 *   <PermissionProvider>
 *     <App />
 *   </PermissionProvider>
 * </AuthProvider>
 * ```
 */
export const PermissionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Get auth state - PermissionProvider must be inside AuthProvider
  const { user, userRole, isAuthenticated } = useAuth();
  
  // Permission state
  const [state, setState] = useState<PermissionState>(initialState);
  
  // Cache for facility-specific permission checks
  const [facilityPermissionCache, setFacilityPermissionCache] = useState<
    Record<string, boolean>
  >({});

  // ==========================================================================
  // INITIALIZE PERMISSIONS ON AUTH CHANGE
  // ==========================================================================

  /**
   * Initialize permissions when user authenticates
   * Option A: Uses role-based defaults
   * Option B (future): Will call GET /api/user/permissions
   */
  const initializePermissions = useCallback(async () => {
    if (!isAuthenticated || !userRole) {
      setState({
        ...initialState,
        loading: false,
        initialized: true,
      });
      return;
    }

    console.log('[PermissionContext] Initializing permissions for role:', userRole);
    
    setState(prev => ({ ...prev, loading: true, error: null }));

    try {
      // =======================================================================
      // OPTION A: Role-based defaults (current implementation)
      // =======================================================================
      const globalPermissions = getDefaultPermissionsByRole(userRole);
      
      // For managers, we could pre-fetch facility permissions here
      // For now, we'll fetch on-demand via checkCanAddAsset
      
      setState({
        facilities: {},
        global: globalPermissions,
        loading: false,
        error: null,
        initialized: true,
      });

      console.log('[PermissionContext] Permissions initialized successfully');

      // =======================================================================
      // OPTION B: Full API (future implementation)
      // =======================================================================
      // Uncomment when backend provides GET /api/user/permissions
      /*
      const response = await PermissionService.fetchUserPermissions();
      
      if (response.success) {
        setState({
          facilities: response.facilities || {},
          global: response.global,
          loading: false,
          error: null,
          initialized: true,
        });
      } else {
        // Fallback to role-based defaults
        setState({
          facilities: {},
          global: getDefaultPermissionsByRole(userRole),
          loading: false,
          error: response.error || 'Failed to load permissions',
          initialized: true,
        });
      }
      */
    } catch (error) {
      console.error('[PermissionContext] Error initializing permissions:', error);
      
      // Fallback to role-based defaults on error
      setState({
        facilities: {},
        global: getDefaultPermissionsByRole(userRole),
        loading: false,
        error: 'Failed to load permissions',
        initialized: true,
      });
    }
  }, [isAuthenticated, userRole]);

  // Initialize on auth change
  useEffect(() => {
    initializePermissions();
  }, [initializePermissions]);

  // Clear cache on user change
  useEffect(() => {
    setFacilityPermissionCache({});
  }, [user?.email]);

  // ==========================================================================
  // HELPER FUNCTIONS
  // ==========================================================================

  /**
   * Check facility-specific permission
   * Uses cached facility permissions if available
   */
  const checkFacilityPermission = useCallback(
    (facilityId: string, permission: keyof FacilityPermissions): boolean => {
      const facilityPerms = state.facilities[facilityId];
      
      if (facilityPerms) {
        return facilityPerms[permission] || false;
      }
      
      // Fallback to global permission based on permission type
      switch (permission) {
        case 'can_asset_add':
          return state.global.can_add_asset;
        case 'can_asset_approve':
          return state.global.can_approve_asset;
        case 'can_transfer':
          return state.global.can_transfer_initiate;
        case 'can_archive':
          return state.global.can_archive_initiate;
        default:
          return false;
      }
    },
    [state.facilities, state.global]
  );

  /**
   * Check if user can add asset to specific facility
   * Makes API call using existing checkAssetPermission endpoint
   */
  const checkCanAddAsset = useCallback(
    async (facilityId?: string): Promise<boolean> => {
      // Directors and admins can always add
      if (userRole === 'director' || userRole === 'admin') {
        return true;
      }

      // Check cache first
      const cacheKey = facilityId || '__any__';
      if (cacheKey in facilityPermissionCache) {
        return facilityPermissionCache[cacheKey];
      }

      try {
        const result = await AssetService.checkAssetPermission(facilityId);
        const canAdd = result.can_add || false;

        // Cache the result
        setFacilityPermissionCache(prev => ({
          ...prev,
          [cacheKey]: canAdd,
        }));

        return canAdd;
      } catch (error) {
        console.error('[PermissionContext] Error checking asset permission:', error);
        return false;
      }
    },
    [userRole, facilityPermissionCache]
  );

  /**
   * Refresh all permissions
   * Call after role change or facility assignment change
   */
  const refreshPermissions = useCallback(async (): Promise<void> => {
    setFacilityPermissionCache({});
    await initializePermissions();
  }, [initializePermissions]);

  // ==========================================================================
  // MEMOIZED CONTEXT VALUE
  // ==========================================================================

  const value = useMemo<PermissionContextType>(() => ({
    // State
    ...state,
    
    // Asset permissions
    canViewAssets: state.global.can_view_assets,
    canAddAsset: state.global.can_add_asset,
    canEditAsset: state.global.can_edit_asset,
    canArchiveInitiate: state.global.can_archive_initiate,
    canArchiveApprove: state.global.can_archive_approve,
    canApproveAsset: state.global.can_approve_asset,
    canTransferInitiate: state.global.can_transfer_initiate,
    canTransferApprove: state.global.can_transfer_approve,
    canViewAssetHistory: state.global.can_view_asset_history,
    
    // Work order permissions
    canViewAllWorkOrders: state.global.can_view_all_work_orders,
    canViewAssignedWorkOrders: state.global.can_view_assigned_work_orders,
    canCreateWorkOrder: state.global.can_create_work_order,
    canEditWorkOrder: state.global.can_edit_work_order,
    canEditClosedWorkOrder: state.global.can_edit_closed_work_order,
    canAssignWorkOrder: state.global.can_assign_work_order,
    canModifyParts: state.global.can_modify_parts,
    canLockWorkOrder: state.global.can_lock_work_order,
    canCloseWorkOrder: state.global.can_close_work_order,
    
    // Purchase permissions
    canViewPurchaseRequests: state.global.can_view_purchase_requests,
    canCreatePurchaseRequest: state.global.can_create_purchase_request,
    canApprovePurchaseRequest: state.global.can_approve_purchase_request,
    canUpdatePurchaseStatus: state.global.can_update_purchase_status,
    
    // Admin permissions
    canManageFacilityAccess: state.global.can_manage_facility_access,
    canAssignRoles: state.global.can_assign_roles,
    canViewUsers: state.global.can_view_users,
    canCreateUsers: state.global.can_create_users,
    canEnableDisableUsers: state.global.can_enable_disable_users,
    
    // Helper functions
    checkFacilityPermission,
    checkCanAddAsset,
    refreshPermissions,
  }), [state, checkFacilityPermission, checkCanAddAsset, refreshPermissions]);

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  );
};

// ============================================================================
// HOOK
// ============================================================================

/**
 * usePermissions Hook
 * 
 * Access permission state and helpers from any component.
 * Must be used within PermissionProvider (which must be within AuthProvider).
 * 
 * @example
 * ```tsx
 * const { canAddAsset, canTransfer, checkFacilityPermission } = usePermissions();
 * 
 * // Global check
 * if (canAddAsset) {
 *   showAddButton();
 * }
 * 
 * // Facility-specific check
 * const canAddToHQ = checkFacilityPermission('HQ', 'can_asset_add');
 * ```
 * 
 * @throws Error if used outside PermissionProvider
 */
export const usePermissions = (): PermissionContextType => {
  const context = useContext(PermissionContext);
  
  if (!context) {
    throw new Error('usePermissions must be used within a PermissionProvider');
  }
  
  return context;
};

// ============================================================================
// UTILITY HOOK: Permission Gate
// ============================================================================

/**
 * usePermissionGate Hook
 * 
 * Convenience hook for common permission check pattern.
 * Returns permission status with loading state.
 * 
 * @example
 * ```tsx
 * const { allowed, loading } = usePermissionGate('canAddAsset');
 * 
 * if (loading) return <Spinner />;
 * if (!allowed) return <AccessDenied />;
 * return <AddAssetForm />;
 * ```
 */
export const usePermissionGate = (
  permission: keyof Omit<PermissionContextType, 
    'facilities' | 'global' | 'loading' | 'error' | 'initialized' |
    'checkFacilityPermission' | 'checkCanAddAsset' | 'refreshPermissions'
  >
): { allowed: boolean; loading: boolean } => {
  const permissions = usePermissions();
  
  return {
    allowed: permissions[permission] as boolean,
    loading: permissions.loading,
  };
};