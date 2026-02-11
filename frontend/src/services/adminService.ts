/**
 * Admin Service
 *
 * API client methods for admin panel: user management, role assignment,
 * and license management.
 *
 * All methods require admin role — the backend enforces this via require_role().
 * Frontend ProtectedRoute with requiredRole="admin" provides UI-level gating.
 */

import { ApiClient, ApiResponse } from './client';
import {
  AdminUser,
  AdminRole,
  AdminModule,
  AdminLicense,
  UserListData,
  UserListParams,
  UserRoleAssignment,
  UpdateUserData,
  CreateLicenseData,
  UpdateLicenseData,
} from '../types/admin.types';

// ===========================
// User Management
// ===========================

/**
 * Fetch paginated list of users with optional search and status filter.
 */
export async function getUsers(params?: UserListParams): Promise<ApiResponse<UserListData>> {
  const queryParts: string[] = [];
  if (params?.search) queryParts.push(`search=${encodeURIComponent(params.search)}`);
  if (params?.status) queryParts.push(`status=${params.status}`);
  if (params?.page) queryParts.push(`page=${params.page}`);
  if (params?.per_page) queryParts.push(`per_page=${params.per_page}`);

  const query = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return ApiClient.get<UserListData>(`/admin/users${query}`);
}

/**
 * Fetch a single user by ID.
 */
export async function getUser(userId: number): Promise<ApiResponse<AdminUser>> {
  return ApiClient.get<AdminUser>(`/admin/users/${userId}`);
}

/**
 * Update a user (activate/deactivate, change email).
 */
export async function updateUser(userId: number, data: UpdateUserData): Promise<ApiResponse<AdminUser>> {
  return ApiClient.put<AdminUser>(`/admin/users/${userId}`, data);
}

/**
 * Unlock a locked-out user account.
 */
export async function unlockUser(userId: number): Promise<ApiResponse<void>> {
  return ApiClient.post<void>(`/admin/users/${userId}/unlock`, {});
}

/**
 * Admin-initiated password reset — sends reset email to user.
 */
export async function resetUserPassword(userId: number): Promise<ApiResponse<void>> {
  return ApiClient.post<void>(`/admin/users/${userId}/reset-password`, {});
}

// ===========================
// Role Assignment
// ===========================

/**
 * Fetch all available roles.
 */
export async function getRoles(): Promise<ApiResponse<{ roles: AdminRole[] }>> {
  return ApiClient.get<{ roles: AdminRole[] }>('/admin/roles');
}

/**
 * Get a user's current role assignment.
 */
export async function getUserRole(userId: number): Promise<ApiResponse<UserRoleAssignment | null>> {
  return ApiClient.get<UserRoleAssignment | null>(`/admin/users/${userId}/role`);
}

/**
 * Assign or change a user's role.
 */
export async function assignRole(
  userId: number,
  roleId: number,
  facilityId?: number,
): Promise<ApiResponse<{ user_role_id: number; role_id: number; role_name: string }>> {
  return ApiClient.post(`/admin/users/${userId}/role`, {
    role_id: roleId,
    facility_id: facilityId ?? null,
  });
}

/**
 * Remove a user's role assignment.
 */
export async function removeRole(userId: number): Promise<ApiResponse<void>> {
  return ApiClient.delete<void>(`/admin/users/${userId}/role`);
}

// ===========================
// License Management
// ===========================

/**
 * Fetch all available modules.
 */
export async function getModules(): Promise<ApiResponse<{ modules: AdminModule[] }>> {
  return ApiClient.get<{ modules: AdminModule[] }>('/admin/modules');
}

/**
 * Fetch all client module licenses.
 */
export async function getLicenses(): Promise<ApiResponse<{ licenses: AdminLicense[] }>> {
  return ApiClient.get<{ licenses: AdminLicense[] }>('/admin/licenses');
}

/**
 * Create a new client module license.
 */
export async function createLicense(
  data: CreateLicenseData,
): Promise<ApiResponse<{ client_module_id: number }>> {
  return ApiClient.post(`/admin/licenses`, data);
}

/**
 * Update an existing license.
 */
export async function updateLicense(
  clientModuleId: number,
  data: UpdateLicenseData,
): Promise<ApiResponse<void>> {
  return ApiClient.put<void>(`/admin/licenses/${clientModuleId}`, data);
}
