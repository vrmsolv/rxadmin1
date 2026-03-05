/**
 * User Management Page
 *
 * Admin page for viewing, searching, and managing users.
 * Features: search, status filter, activate/deactivate, unlock, reset password.
 */

import React, { useState, useEffect, useCallback } from 'react';
import * as adminService from '../../services/adminService';
import type { AdminUser, UserListParams } from '../../types/admin.types';
import styles from '../../components/admin/AdminLayout.module.css';

interface Props {
  toast: {
    showSuccess: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

const UserManagement: React.FC<Props> = ({ toast }) => {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    userId: number;
    action: string;
    message: string;
  } | null>(null);

  const perPage = 25;

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    const params: UserListParams = { page, per_page: perPage };
    if (search) params.search = search;
    if (statusFilter) params.status = statusFilter as UserListParams['status'];

    const res = await adminService.getUsers(params);
    if (res.success && res.data) {
      setUsers(res.data.users);
      setTotal(res.data.total);
    } else {
      toast.showError(res.error || 'Failed to load users');
    }
    setLoading(false);
  }, [page, search, statusFilter, toast]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Debounced search
  const [searchInput, setSearchInput] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleActivate = async (userId: number, activate: boolean) => {
    setActionLoading(userId);
    const res = await adminService.updateUser(userId, { is_active: activate });
    if (res.success) {
      toast.showSuccess(activate ? 'User activated' : 'User deactivated');
      fetchUsers();
    } else {
      toast.showError(res.error || 'Failed to update user');
    }
    setActionLoading(null);
    setConfirmDialog(null);
  };

  const handleUnlock = async (userId: number) => {
    setActionLoading(userId);
    const res = await adminService.unlockUser(userId);
    if (res.success) {
      toast.showSuccess(res.message || 'Account unlocked');
      fetchUsers();
    } else {
      toast.showError(res.error || 'Failed to unlock account');
    }
    setActionLoading(null);
  };

  const handleResetPassword = async (userId: number) => {
    setActionLoading(userId);
    const res = await adminService.resetUserPassword(userId);
    if (res.success) {
      toast.showSuccess(res.message || 'Password reset email sent');
    } else {
      toast.showError(res.error || 'Failed to send reset email');
    }
    setActionLoading(null);
    setConfirmDialog(null);
  };

  const getStatusBadge = (user: AdminUser) => {
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      return <span className={`${styles.badge} ${styles.badgeLocked}`}>Locked</span>;
    }
    if (user.is_active) {
      return <span className={`${styles.badge} ${styles.badgeActive}`}>Active</span>;
    }
    return <span className={`${styles.badge} ${styles.badgeInactive}`}>Inactive</span>;
  };

  const isLocked = (user: AdminUser) =>
    !!(user.locked_until && new Date(user.locked_until) > new Date());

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
        <select
          className={styles.filterSelect}
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Status</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="locked">Locked</option>
        </select>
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
                  <th>Role</th>
                  <th>Status</th>
                  <th>Auth</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.user_id}>
                    <td>{user.email}</td>
                    <td>{user.client_name || '—'}</td>
                    <td>{user.role_name || '—'}</td>
                    <td>{getStatusBadge(user)}</td>
                    <td>{user.auth_method}</td>
                    <td>
                      {user.created_dt
                        ? new Date(user.created_dt).toLocaleDateString()
                        : '—'}
                    </td>
                    <td>
                      <div className={styles.actions}>
                        {user.is_active ? (
                          <button
                            className={styles.actionBtnDanger}
                            disabled={actionLoading === user.user_id}
                            onClick={() =>
                              setConfirmDialog({
                                userId: user.user_id,
                                action: 'deactivate',
                                message: `Deactivate ${user.email}? They will not be able to log in.`,
                              })
                            }
                          >
                            Deactivate
                          </button>
                        ) : (
                          <button
                            className={styles.actionBtn}
                            disabled={actionLoading === user.user_id}
                            onClick={() => handleActivate(user.user_id, true)}
                          >
                            Activate
                          </button>
                        )}
                        {isLocked(user) && (
                          <button
                            className={styles.actionBtn}
                            disabled={actionLoading === user.user_id}
                            onClick={() => handleUnlock(user.user_id)}
                          >
                            Unlock
                          </button>
                        )}
                        {user.auth_method !== 'oauth2' && (
                          <button
                            className={styles.actionBtn}
                            disabled={actionLoading === user.user_id}
                            onClick={() =>
                              setConfirmDialog({
                                userId: user.user_id,
                                action: 'reset-password',
                                message: `Send password reset email to ${user.email}?`,
                              })
                            }
                          >
                            Reset PW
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

      {/* Confirm Dialog */}
      {confirmDialog && (
        <div className={styles.overlay} onClick={() => setConfirmDialog(null)}>
          <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
            <div className={styles.dialogTitle}>Confirm Action</div>
            <div className={styles.dialogMessage}>{confirmDialog.message}</div>
            <div className={styles.dialogActions}>
              <button
                className={styles.actionBtn}
                onClick={() => setConfirmDialog(null)}
              >
                Cancel
              </button>
              <button
                className={styles.actionBtnPrimary}
                onClick={() => {
                  if (confirmDialog.action === 'deactivate') {
                    handleActivate(confirmDialog.userId, false);
                  } else if (confirmDialog.action === 'reset-password') {
                    handleResetPassword(confirmDialog.userId);
                  }
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default UserManagement;
