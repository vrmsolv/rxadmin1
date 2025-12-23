/**
 * ModuleLanding Page
 * 
 * Main landing page for module selection.
 * 
 * ============================================================================
 * OPTION C BEHAVIOR
 * ============================================================================
 * 
 * | State              | Visual           | On Click               |
 * |--------------------|------------------|------------------------|
 * | Licensed + Role    | Active (colored) | Navigate               |
 * | Licensed + No Role | Active (colored) | Toast "Admin required" |
 * | Not Licensed       | Locked (grayed)  | Toast "Contact sales"  |
 * 
 * All cards are clickable. Toast provides feedback for access denial.
 * 
 * @module pages/ModuleLanding
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

// Context imports
import { useAuth } from '../../contexts/AuthContext';
import { useLicense } from '../../contexts/LicenseContext';

// Component imports
import { ModuleGrid } from '../../components/modules/ModuleGrid';
import { Toast, useToast } from '../../components/common/Toast';

// Hook imports
import { useModules } from '../../hooks/useModules';

// Type imports
import type { Module, NotificationItem } from '../../types/module.types';

// Style imports
import styles from './ModuleLanding.module.css';

/** LocalStorage key for last visited module */
const LAST_VISITED_KEY = 'massrx_last_visited_module';

/** Placeholder: Show quick stats on cards */
const showStats = true;

/** Mock notifications - TODO: Replace with real data */
const MOCK_NOTIFICATIONS: NotificationItem[] = [
  { id: 1, title: 'Asset Update', message: 'New asset added to inventory', time: '5m ago', unread: true },
  { id: 2, title: 'Work Order', message: 'WO-2024-0156 completed', time: '1h ago', unread: true },
  { id: 3, title: 'System', message: 'Scheduled maintenance tonight', time: '2h ago', unread: false },
];

/**
 * ModuleLanding Component
 */
const ModuleLanding: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { isLicensed, loading: licenseLoading } = useLicense();
  const { modules, isLoading, error, refetch, moduleNames } = useModules();
  const { toasts, showWarning, removeToast } = useToast();
  
  // Dropdown states
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [notifications, setNotifications] = useState(MOCK_NOTIFICATIONS);
  
  // Refs for dropdown click outside handling
  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  
  // Last visited module tracking (for continue banner only, not sorting)
  const [lastVisitedId, setLastVisitedId] = useState<string | null>(() => {
    return localStorage.getItem(LAST_VISITED_KEY);
  });

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };
    
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /**
   * Check if user has role access for a module
   */
  const hasRoleAccess = useCallback((requiredRole: string): boolean => {
    if (!user?.role) return false;
    return user.role === requiredRole;
  }, [user?.role]);

  /**
   * Handle module click
   * 
   * All cards fire this - we check access and either navigate or show toast.
   * 
   * @param module - The clicked module
   * @param isModuleLicensed - Whether user has license
   * @param hasModuleRoleAccess - Whether user has role access
   */
  const handleModuleClick = useCallback((
    module: Module, 
    isModuleLicensed: boolean, 
    hasModuleRoleAccess: boolean
  ) => {
    // Not licensed → Toast
    if (!isModuleLicensed) {
      showWarning(`License Required: Your organization does not have a license for ${module.name}. Contact sales to unlock.`);
      return;
    }

    // Licensed but no role access → Toast
    if (!hasModuleRoleAccess) {
      showWarning(`Access Denied: ${module.name} requires admin privileges. Please contact your administrator.`);
      return;
    }
    
    // All checks passed → Navigate
    localStorage.setItem(LAST_VISITED_KEY, module.id);
    setLastVisitedId(module.id);
    navigate(module.route);
  }, [navigate, showWarning]);

  /**
   * Sort modules: Licensed first, then by displayOrder
   * NOTE: Does NOT reorder based on last visited - that's handled by the continue banner
   */
  const sortedModules = useMemo(() => {
    return [...modules].sort((a, b) => {
      const aLicensed = licenseLoading ? true : isLicensed(a.name);
      const bLicensed = licenseLoading ? true : isLicensed(b.name);
      
      // Licensed modules first
      if (aLicensed && !bLicensed) return -1;
      if (!aLicensed && bLicensed) return 1;
      
      // Then by displayOrder
      return (a.displayOrder || 0) - (b.displayOrder || 0);
    });
  }, [modules, isLicensed, licenseLoading]);

  /**
   * Get last visited module for "Continue" banner
   */
  const lastVisitedModule = useMemo(() => {
    if (!lastVisitedId) return null;
    return modules.find(m => m.id === lastVisitedId) || null;
  }, [modules, lastVisitedId]);

  /**
   * Handle continue banner click
   */
  const handleContinueClick = useCallback(() => {
    if (lastVisitedModule) {
      const licensed = isLicensed(lastVisitedModule.name);
      const roleAccess = lastVisitedModule.requiredRole 
        ? hasRoleAccess(lastVisitedModule.requiredRole) 
        : true;
      handleModuleClick(lastVisitedModule, licensed, roleAccess);
    }
  }, [lastVisitedModule, isLicensed, hasRoleAccess, handleModuleClick]);

  // User display info
  const userEmail = user?.email || 'User';
  const userRole = user?.role || 'User';
  const userName = userEmail.split('@')[0];
  const userInitials = userName.slice(0, 2).toUpperCase();
  const unreadCount = notifications.filter(n => n.unread).length;

  // Time-based greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const handleMarkAllRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, unread: false })));
  };

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/');
    } catch (err) {
      console.error('Logout failed:', err);
    }
  };

  return (
    <div className={styles.wrapper}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerInner}>
          {/* Logo */}
          <div className={styles.logoSection}>
            <div className={styles.logoMark}>M</div>
            <span className={styles.logoText}>MassRx</span>
          </div>

          {/* Actions */}
          <div className={styles.headerActions}>
            {/* Notifications */}
            <div className={styles.dropdownContainer} ref={notifRef}>
              <button
                className={styles.iconButton}
                onClick={() => setShowNotifications(!showNotifications)}
                aria-label="Notifications"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                  <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                </svg>
                {unreadCount > 0 && (
                  <span className={styles.notificationBadge}>{unreadCount}</span>
                )}
              </button>

              {showNotifications && (
                <div className={styles.dropdownMenu}>
                  <div className={styles.dropdownHeader}>
                    <span className={styles.dropdownTitle}>Notifications</span>
                    <button className={styles.markReadBtn} onClick={handleMarkAllRead}>
                      Mark all read
                    </button>
                  </div>
                  <div className={styles.notificationsList}>
                    {notifications.map((notif) => (
                      <div
                        key={notif.id}
                        className={`${styles.notificationItem} ${notif.unread ? styles.unread : ''}`}
                      >
                        <div className={styles.notificationDot} />
                        <div className={styles.notificationContent}>
                          <div className={styles.notificationTitle}>{notif.title}</div>
                          <div className={styles.notificationMessage}>{notif.message}</div>
                          <div className={styles.notificationTime}>{notif.time}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className={styles.dropdownFooter}>
                    <button className={styles.viewAllBtn}>View all notifications</button>
                  </div>
                </div>
              )}
            </div>

            {/* User Menu */}
            <div className={styles.dropdownContainer} ref={userMenuRef}>
              <button
                className={styles.userMenuTrigger}
                onClick={() => setShowUserMenu(!showUserMenu)}
                aria-label="User menu"
              >
                <div className={styles.userAvatar}>{userInitials}</div>
                <div className={styles.userInfoBrief}>
                  <span className={styles.userName}>{userName}</span>
                  <span className={styles.userRole}>{userRole}</span>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>

              {showUserMenu && (
                <div className={`${styles.dropdownMenu} ${styles.userMenu}`}>
                  <div className={styles.userMenuHeader}>
                    <div className={`${styles.userAvatar} ${styles.large}`}>{userInitials}</div>
                    <div className={styles.userDetails}>
                      <span className={styles.userFullname}>{userName}</span>
                      <span className={styles.userEmail}>{userEmail}</span>
                      <span className={styles.userOrg}>{user?.client_id || 'Organization'}</span>
                    </div>
                  </div>
                  <div className={styles.dropdownDivider} />
                  <div className={styles.menuItems}>
                    <button className={styles.menuItem}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                        <circle cx="12" cy="7" r="4"></circle>
                      </svg>
                      Profile Settings
                    </button>
                    <button className={styles.menuItem}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="3"></circle>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                      </svg>
                      Preferences
                    </button>
                    <div className={styles.dropdownDivider} />
                    <button className={`${styles.menuItem} ${styles.danger}`} onClick={handleLogout}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                        <polyline points="16 17 21 12 16 7"></polyline>
                        <line x1="21" y1="12" x2="9" y2="12"></line>
                      </svg>
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className={styles.mainContent}>
        {/* Welcome Section */}
        <section className={styles.welcomeSection}>
          <h1 className={styles.welcomeGreeting}>
            {getGreeting()}, <span className={styles.welcomeName}>{userName}</span>
          </h1>
          <p className={styles.welcomeSubtitle}>
            Select a module to continue your healthcare management workflow
          </p>
        </section>

        {/* Continue Banner */}
        {lastVisitedModule && (
          <div
            className={styles.continueBanner}
            style={{ '--banner-color': lastVisitedModule.color } as React.CSSProperties}
            onClick={handleContinueClick}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && handleContinueClick()}
          >
            <div className={styles.continueContent}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
              <div className={styles.continueText}>
                <span className={styles.continueLabel}>Continue where you left off</span>
                <span className={styles.continueModule}>{lastVisitedModule.name}</span>
              </div>
            </div>
            <div className={styles.continueAction}>
              <span>Open</span>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="5" y1="12" x2="19" y2="12"></line>
                <polyline points="12 5 19 12 12 19"></polyline>
              </svg>
            </div>
          </div>
        )}

        {/* Module Grid */}
        <ModuleGrid
          modules={sortedModules}
          onModuleClick={handleModuleClick}
          isLoading={isLoading || licenseLoading}
          error={error}
          onRetry={refetch}
          lastVisitedId={lastVisitedId || undefined}
          showStats={showStats}
          checkLicense={(moduleName) => licenseLoading ? true : isLicensed(moduleName)}
          checkRoleAccess={hasRoleAccess}
        />
      </main>

      {/* Toast Container */}
      <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 9999 }}>
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            message={toast.message}
            type={toast.type}
            onClose={() => removeToast(toast.id)}
          />
        ))}
      </div>
    </div>
  );
};

export default ModuleLanding;