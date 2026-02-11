/**
 * Role Assignment Page
 *
 * Admin page for assigning/removing roles for users.
 * Shows user list with current role and dropdown to change role.
 */

import React, { useState, useEffect, useCallback } from 'react';
import * as adminService from '../../services/adminService';
import type { AdminUser, AdminRole, UserListParams } from '../../types/admin.types';
import styles from '../../components/admin/AdminLayout.module.css';

interface Props {
  toast: {
    showSuccess: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

const RoleAssignment: React.FC<Props> = ({ toast }) => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<number | null>(null);

  // Track pending role selections (user_id → role_id)
  const [pendingRoles, setPendingRoles] = useState<Record<number, number>>({});

  const perPage = 25;

  const fetchData = useCallback(async () => {
    setLoading(true);
    const params: UserListParams = { page, per_page: perPage };
    if (search) params.search = search;

    const [usersRes, rolesRes] = await Promise.all([
      adminService.getUsers(params),
      adminService.getRoles(),
    ]);

    if (usersRes.success && usersRes.data) {
      setUsers(usersRes.data.users);
      setTotal(usersRes.data.total);
    } else {
      toast.showError(usersRes.error || 'Failed to load users');
    }

    if (rolesRes.success && rolesRes.data) {
      setRoles(rolesRes.data.roles);
    }

    setLoading(false);
  }, [page, search, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Debounced search
  const [searchInput, setSearchInput] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleAssignRole = async (userId: number) => {
    const roleId = pendingRoles[userId];
    if (!roleId) return;

    setActionLoading(userId);
    const res = await adminService.assignRole(userId, roleId);
    if (res.success) {
      toast.showSuccess(res.message || 'Role assigned');
      setPendingRoles((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      fetchData();
    } else {
      toast.showError(res.error || 'Failed to assign role');
    }
    setActionLoading(null);
  };

  const handleRemoveRole = async (userId: number) => {
    setActionLoading(userId);
    const res = await adminService.removeRole(userId);
    if (res.success) {
      toast.showSuccess('Role removed');
      fetchData();
    } else {
      toast.showError(res.error || 'Failed to remove role');
    }
    setActionLoading(null);
  };

  const totalPages = Math.ceil(total / perPage);

  return (
    <>
      {/* Toolbar */}
      <div className={styles.toolbar}>
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search by email..."
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>

      {/* Table */}
      <div className={styles.tableWrapper}>
        {loading ? (
          <div className={styles.loading}>Loading users...</div>
        ) : users.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No users found</p>
          </div>
        ) : (
          <>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Client</th>
                  <th>Current Role</th>
                  <th>Assign Role</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.user_id}>
                    <td>{user.email}</td>
                    <td>{user.client_name || '—'}</td>
                    <td>
                      {user.role_name ? (
                        <span className={`${styles.badge} ${styles.badgeActive}`}>
                          {user.role_name}
                        </span>
                      ) : (
                        <span className={`${styles.badge} ${styles.badgeNo}`}>
                          None
                        </span>
                      )}
                    </td>
                    <td>
                      <select
                        className={styles.roleSelect}
                        value={pendingRoles[user.user_id] || user.role_id || ''}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          if (val) {
                            setPendingRoles((prev) => ({ ...prev, [user.user_id]: val }));
                          }
                        }}
                        disabled={actionLoading === user.user_id}
                      >
                        <option value="">Select role...</option>
                        {roles.map((role) => (
                          <option key={role.role_id} value={role.role_id}>
                            {role.role_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <div className={styles.actions}>
                        {pendingRoles[user.user_id] &&
                          pendingRoles[user.user_id] !== user.role_id && (
                            <button
                              className={styles.actionBtnPrimary}
                              disabled={actionLoading === user.user_id}
                              onClick={() => handleAssignRole(user.user_id)}
                            >
                              Save
                            </button>
                          )}
                        {user.role_id && (
                          <button
                            className={styles.actionBtnDanger}
                            disabled={actionLoading === user.user_id}
                            onClick={() => handleRemoveRole(user.user_id)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className={styles.pagination}>
                <span className={styles.pageInfo}>
                  Showing {(page - 1) * perPage + 1}–
                  {Math.min(page * perPage, total)} of {total}
                </span>
                <div className={styles.pageButtons}>
                  <button
                    className={styles.pageBtn}
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <button
                    className={styles.pageBtn}
                    disabled={page >= totalPages}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};

export default RoleAssignment;
