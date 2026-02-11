/**
 * License Management Page
 *
 * Admin page for managing client module licenses.
 * Features: view all licenses, toggle licensed status, add new licenses.
 */

import React, { useState, useEffect, useCallback } from 'react';
import * as adminService from '../../services/adminService';
import type { AdminLicense } from '../../types/admin.types';
import styles from '../../components/admin/AdminLayout.module.css';

interface Props {
  toast: {
    showSuccess: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

const LicenseManagement: React.FC<Props> = ({ toast }) => {
  const [licenses, setLicenses] = useState<AdminLicense[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state
  const [newClientId, setNewClientId] = useState('');
  const [newModuleName, setNewModuleName] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    const res = await adminService.getLicenses();
    if (res.success && res.data) {
      setLicenses(res.data.licenses);
    } else {
      toast.showError(res.error || 'Failed to load licenses');
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleToggleLicensed = async (license: AdminLicense) => {
    setActionLoading(license.client_module_id);
    const res = await adminService.updateLicense(license.client_module_id, {
      licensed: !license.licensed,
    });
    if (res.success) {
      toast.showSuccess(
        `${license.module_name} ${!license.licensed ? 'enabled' : 'disabled'} for ${license.client_name || 'client'}`
      );
      fetchData();
    } else {
      toast.showError(res.error || 'Failed to update license');
    }
    setActionLoading(null);
  };

  const handleToggleAutoRenew = async (license: AdminLicense) => {
    setActionLoading(license.client_module_id);
    const res = await adminService.updateLicense(license.client_module_id, {
      auto_renew: !license.auto_renew,
    });
    if (res.success) {
      toast.showSuccess('Auto-renew updated');
      fetchData();
    } else {
      toast.showError(res.error || 'Failed to update');
    }
    setActionLoading(null);
  };

  const handleAddLicense = async () => {
    if (!newClientId || !newModuleName) {
      toast.showError('Client ID and module are required');
      return;
    }

    const res = await adminService.createLicense({
      client_id: parseInt(newClientId, 10),
      module_name: newModuleName,
    });

    if (res.success) {
      toast.showSuccess('License created');
      setNewClientId('');
      setNewModuleName('');
      setShowAddForm(false);
      fetchData();
    } else {
      toast.showError(res.error || 'Failed to create license');
    }
  };

  // Get unique clients from existing licenses for the add form
  const uniqueClients = Array.from(
    new Map(
      licenses
        .filter((l) => l.client_id && l.client_name)
        .map((l) => [l.client_id, { id: l.client_id, name: l.client_name! }])
    ).values()
  );

  // Get module names from licenses (since common.modules may be empty)
  const moduleNames = Array.from(
    new Set(licenses.map((l) => l.module_name))
  ).sort();

  return (
    <>
      {/* Toolbar */}
      <div className={styles.toolbar}>
        <button
          className={styles.actionBtnPrimary}
          onClick={() => setShowAddForm(!showAddForm)}
        >
          {showAddForm ? 'Cancel' : 'Add License'}
        </button>
      </div>

      {/* Add License Form */}
      {showAddForm && (
        <div className={styles.addForm}>
          <select
            value={newClientId}
            onChange={(e) => setNewClientId(e.target.value)}
          >
            <option value="">Select client...</option>
            {uniqueClients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (ID: {c.id})
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Module name (e.g. RxAsset)"
            value={newModuleName}
            onChange={(e) => setNewModuleName(e.target.value)}
            list="module-names"
          />
          <datalist id="module-names">
            {moduleNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <button className={styles.actionBtnPrimary} onClick={handleAddLicense}>
            Create
          </button>
        </div>
      )}

      {/* Table */}
      <div className={styles.tableWrapper}>
        {loading ? (
          <div className={styles.loading}>Loading licenses...</div>
        ) : licenses.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No licenses found</p>
          </div>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Client</th>
                <th>Module</th>
                <th>Licensed</th>
                <th>Start Date</th>
                <th>End Date</th>
                <th>Auto-Renew</th>
              </tr>
            </thead>
            <tbody>
              {licenses.map((lic) => (
                <tr key={lic.client_module_id}>
                  <td>{lic.client_name || `Client ${lic.client_id}`}</td>
                  <td>{lic.display_name || lic.module_name}</td>
                  <td>
                    <label className={styles.toggleSwitch}>
                      <input
                        type="checkbox"
                        checked={lic.licensed}
                        onChange={() => handleToggleLicensed(lic)}
                        disabled={actionLoading === lic.client_module_id}
                      />
                      <span className={styles.toggleSlider} />
                    </label>
                  </td>
                  <td>
                    {lic.license_startdate
                      ? new Date(lic.license_startdate).toLocaleDateString()
                      : '—'}
                  </td>
                  <td>
                    {lic.license_enddate
                      ? new Date(lic.license_enddate).toLocaleDateString()
                      : '—'}
                  </td>
                  <td>
                    <label className={styles.toggleSwitch}>
                      <input
                        type="checkbox"
                        checked={lic.auto_renew}
                        onChange={() => handleToggleAutoRenew(lic)}
                        disabled={actionLoading === lic.client_module_id}
                      />
                      <span className={styles.toggleSlider} />
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};

export default LicenseManagement;
