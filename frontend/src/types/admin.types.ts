/**
 * Admin Panel Type Definitions
 *
 * Types for user management, role assignment, and license management admin pages.
 */

// ===========================
// User Management
// ===========================

/** User as returned by the admin API */
export interface AdminUser {
  user_id: number;
  email: string;
  is_active: boolean;
  auth_method: 'local' | 'oauth2' | 'both';
  client_id: number | null;
  client_name: string | null;
  role_name: string | null;
  role_id: number | null;
  created_dt: string | null;
  failed_attempts: number;
  locked_until: string | null;
  sso_provider: string | null;
  mfa_enabled?: boolean;
}

/** Paginated user list response */
export interface UserListData {
  users: AdminUser[];
  total: number;
  page: number;
  per_page: number;
}

/** Parameters for listing users */
export interface UserListParams {
  search?: string;
  status?: 'active' | 'inactive' | 'locked';
  page?: number;
  per_page?: number;
}

/** Fields that can be updated on a user */
export interface UpdateUserData {
  is_active?: boolean;
  email?: string;
}

// ===========================
// Role Assignment
// ===========================

/** Role definition from asset.roles */
export interface AdminRole {
  role_id: number;
  role_name: string;
}

/** User's current role assignment */
export interface UserRoleAssignment {
  user_role_id: number;
  role_id: number;
  role_name: string;
  facility_id: number | null;
}

// ===========================
// License Management
// ===========================

/** Module definition from common.modules */
export interface AdminModule {
  module_id: number;
  module_name: string;
  display_name: string | null;
  description: string | null;
  is_active: boolean;
}

/** Client module license */
export interface AdminLicense {
  client_module_id: number;
  client_id: number;
  client_name: string | null;
  module_name: string;
  display_name: string | null;
  licensed: boolean;
  license_startdate: string | null;
  license_enddate: string | null;
  auto_renew: boolean;
}

/** Fields for creating a new license */
export interface CreateLicenseData {
  client_id: number;
  module_name: string;
  license_startdate?: string;
  license_enddate?: string;
  auto_renew?: boolean;
}

/** Fields for updating an existing license */
export interface UpdateLicenseData {
  licensed?: boolean;
  license_startdate?: string;
  license_enddate?: string;
  auto_renew?: boolean;
}
