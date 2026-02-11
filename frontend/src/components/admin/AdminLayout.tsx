/**
 * Admin Layout Component
 *
 * Tab-based layout for admin panel pages.
 * Renders header with back button, tab navigation, and active tab content.
 *
 * Tabs: Users | Roles | Licenses
 */

import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useToast, ToastContainer } from '../common/Toast';
import UserManagement from '../../pages/admin/UserManagement';
import RoleAssignment from '../../pages/admin/RoleAssignment';
import LicenseManagement from '../../pages/admin/LicenseManagement';
import styles from './AdminLayout.module.css';

type TabKey = 'users' | 'roles' | 'licenses';

interface TabDef {
  key: TabKey;
  label: string;
}

const TABS: TabDef[] = [
  { key: 'users', label: 'Users' },
  { key: 'roles', label: 'Roles' },
  { key: 'licenses', label: 'Licenses' },
];

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  // Read initial tab from URL query param (default: users)
  const tabParam = searchParams.get('tab') as TabKey | null;
  const [activeTab, setActiveTab] = useState<TabKey>(
    tabParam && TABS.some(t => t.key === tabParam) ? tabParam : 'users'
  );

  // Sync tab to URL
  useEffect(() => {
    setSearchParams({ tab: activeTab }, { replace: true });
  }, [activeTab, setSearchParams]);

  const handleTabChange = (tab: TabKey) => {
    setActiveTab(tab);
  };

  return (
    <div className={styles.wrapper}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerInner}>
          <button
            className={styles.backButton}
            onClick={() => navigate('/modules')}
            aria-label="Back to modules"
          >
            <ArrowLeft size={20} />
          </button>
          <span className={styles.headerTitle}>Admin Panel</span>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className={styles.tabBar}>
        {TABS.map((tab) => (
          <button
            key={tab.key}
            className={`${styles.tab} ${activeTab === tab.key ? styles.tabActive : ''}`}
            onClick={() => handleTabChange(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Toast Container */}
      <ToastContainer toasts={toast.toasts} onRemove={toast.removeToast} />

      {/* Tab Content */}
      <div className={styles.content}>
        {activeTab === 'users' && <UserManagement toast={toast} />}
        {activeTab === 'roles' && <RoleAssignment toast={toast} />}
        {activeTab === 'licenses' && <LicenseManagement toast={toast} />}
      </div>
    </div>
  );
};

export default AdminLayout;
