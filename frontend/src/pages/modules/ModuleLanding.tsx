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
import { AlertTriangle } from 'lucide-react';

// Context imports
import { useAuth } from '../../contexts/AuthContext';
import { useLicense } from '../../contexts/LicenseContext';

// Component imports
import { ModuleGrid } from '../../components/modules/ModuleGrid';
import { Toast, useToast } from '../../components/common/Toast';
import { FacilitySelector } from '../../components/common/FacilitySelector';

// Hook imports
import { useModules } from '../../hooks/useModules';

// Type imports
import type { Module } from '../../types/module.types';
import { TOAST_MESSAGES } from '../../types/module.types';

// Style imports
import styles from './ModuleLanding.module.css';

/** LocalStorage key for last visited module */
const LAST_VISITED_KEY = 'massrx_last_visited_module';

/**
 * Show quick stats on module cards.
 *
 * NOTE: Stats are currently placeholder data ("No data yet").
 * Set to `false` to hide stats section entirely.
 * When backend stats API is implemented, this can be set to `true`
 * and real data will be fetched per module.
 *
 * @see ModuleCard component for stats display logic
 */
const showStats = true;

/**
 * ModuleLanding Component
 */
const ModuleLanding: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { isLicensed, getModuleState, loading: licenseLoading, facilityId, setFacilityId } = useLicense();
  const { modules, isLoading, error, refetch } = useModules();
  const { toasts, showWarning, removeToast } = useToast();
  
  // Dropdown states
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  
  // Refs for dropdown click outside handling
  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  
  // Last visited module tracking (for continue banner only, not sorting)
  const [lastVisitedId, setLastVisitedId] = useState<string | null>(() => {
    return localStorage.getItem(LAST_VISITED_KEY);
  });

  // Check if user is admin (for admin panel link and pending users badge)
  const isAdmin = useMemo(() => {
    return ['admin', 'superadmin'].includes(user?.role?.toLowerCase() || '');
  }, [user?.role]);

  // Build list of available facilities from user context
  const availableFacilities = useMemo(() => {
    const facilities: string[] = [];

    // Add user's primary facility
    if (user?.facility_id) {
      facilities.push(user.facility_id);
    }

    // Add manager facilities (for users who manage multiple facilities)
    if (user?.manager_facilities) {
      user.manager_facilities.forEach((f) => {
        if (!facilities.includes(f)) {
          facilities.push(f);
        }
      });
    }

    return facilities;
  }, [user?.facility_id, user?.manager_facilities]);

  // Pending users count for header badge (admin users only)
  const [pendingUsersCount, _setPendingUsersCount] = useState(0);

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
   *
   * If user has no role at all (pending approval), they cannot access ANY module.
   */
  const hasRoleAccess = useCallback((requiredRole: string): boolean => {
    // Pending approval users have no access to any module
    if (!user?.role) return false;
    return user.role === requiredRole;
  }, [user?.role]);


  /**
   * Handle module click
   *
   * All cards fire this - we check access and either navigate or show toast.
   * Toast messages are defined in TOAST_MESSAGES constant.
   *
   * @param module - The clicked module
   * @param isModuleLicensed - Whether user has license
   * @param hasModuleRoleAccess - Whether user has role access
   *
   * @see TOAST_MESSAGES in module.types.ts
   * @see Module_Landing_Todo.md for message spec
   */
  const handleModuleClick = useCallback((
    module: Module,
    _isModuleLicensed: boolean,
    hasModuleRoleAccess: boolean
  ) => {
    // Get detailed module state for specific toast messages
    // Use module.id (module_name) not module.name (display_name)
    const moduleState = getModuleState(module.id);

    // Check module state and show appropriate toast
    switch (moduleState) {
      case 'maintenance':
        showWarning(TOAST_MESSAGES.maintenance(module.name));
        return;
      case 'expired':
        showWarning(TOAST_MESSAGES.expired(module.name));
        return;
      case 'suspended':
        showWarning(TOAST_MESSAGES.suspended(module.name));
        return;
      case 'cancelled':
        showWarning(TOAST_MESSAGES.cancelled(module.name));
        return;
      case 'no_license':
        showWarning(TOAST_MESSAGES.no_license(module.name));
        return;
    }

    // Licensed but no role access → Toast
    if (!hasModuleRoleAccess) {
      showWarning(TOAST_MESSAGES.no_role(module.name));
      return;
    }

    // All checks passed → Navigate
    localStorage.setItem(LAST_VISITED_KEY, module.id);
    setLastVisitedId(module.id);
    navigate(module.route);
  }, [navigate, showWarning, getModuleState]);

  /**
   * Sort modules: Licensed first, then by displayOrder
   * NOTE: Does NOT reorder based on last visited - that's handled by the continue banner
   */
  const sortedModules = useMemo(() => {
    return [...modules].sort((a, b) => {
      // Use module.id (module_name) not module.name (display_name)
      const aLicensed = licenseLoading ? true : isLicensed(a.id);
      const bLicensed = licenseLoading ? true : isLicensed(b.id);
      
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

  // Check if user is pending approval (LDAP user with no role)
  const isPendingApproval = !user?.role;

  // User display info
  const userEmail = user?.email || 'User';
  const userRole = user?.role || (isPendingApproval ? 'Pending Approval' : 'User');
  const userName = userEmail.split('@')[0];
  const userInitials = userName.slice(0, 2).toUpperCase();

  // Time-based greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };


  const handleLogout = async () => {
    try {
      await logout();
      navigate('/');
    } catch {
      // Logout failed silently - user will remain on the page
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

          {/* Facility Selector - Shows when user has multiple facilities */}
          <FacilitySelector
            currentFacilityId={facilityId}
            availableFacilities={availableFacilities}
            onFacilityChange={setFacilityId}
          />

          {/* Actions */}
          <div className={styles.headerActions}>
            {/* Pending Users Badge - Admin only */}
            {isAdmin && pendingUsersCount > 0 && (
              <button
                className={styles.pendingBadgeButton}
                onClick={() => navigate('/admin?tab=users')}
                aria-label={`${pendingUsersCount} pending user approvals`}
                title="Pending user approvals"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                  <circle cx="9" cy="7" r="4"></circle>
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                  <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
                <span className={styles.pendingBadge}>
                  {pendingUsersCount > 99 ? '99+' : pendingUsersCount}
                </span>
              </button>
            )}

            {/*
              Notifications Dropdown

              NOTE: Notifications feature is coming soon.
              When backend notification API is implemented:
              1. Create notificationService.ts with fetch/mark-read methods
              2. Add notification state and polling/websocket updates
              3. Replace the "Coming Soon" UI with actual notification list

              @see Backend implementation needed: notification table + API endpoints
            */}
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
              </button>

              {showNotifications && (
                <div className={styles.dropdownMenu}>
                  <div className={styles.dropdownHeader}>
                    <span className={styles.dropdownTitle}>Notifications</span>
                  </div>
                  <div className={styles.notificationsEmpty}>
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.4">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                      <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                    </svg>
                    <p className={styles.emptyTitle}>Coming Soon</p>
                    <p className={styles.emptySubtitle}>
                      Real-time notifications will appear here
                    </p>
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
                    <button
                      className={styles.menuItem}
                      onClick={() => showWarning('Profile Settings: Coming soon')}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                        <circle cx="12" cy="7" r="4"></circle>
                      </svg>
                      Profile Settings
                    </button>
                    <button
                      className={styles.menuItem}
                      onClick={() => showWarning('Preferences: Coming soon')}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="3"></circle>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                      </svg>
                      Preferences
                    </button>
                    {isAdmin && (
                      <>
                        <div className={styles.dropdownDivider} />
                        <button
                          className={styles.menuItem}
                          onClick={() => { setShowUserMenu(false); navigate('/admin'); }}
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                          </svg>
                          Admin Panel
                        </button>
                      </>
                    )}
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
          <div className={styles.welcomeContent}>
            <div>
              <h1 className={styles.welcomeGreeting}>
                {getGreeting()}, <span className={styles.welcomeName}>{userName}</span>
              </h1>
              <p className={styles.welcomeSubtitle}>
                {isPendingApproval
                  ? 'Your account is pending approval'
                  : 'Select a module to continue your healthcare management workflow'}
              </p>
            </div>
            {/* Quick Actions */}
            {!isPendingApproval && (
              <div className={styles.quickActions}>
                <button
                  className={styles.quickActionButton}
                  onClick={() => navigate('/rxasset/work-orders/new')}
                  title="Create a new work order"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Create Work Order
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Pending Approval Banner */}
        {isPendingApproval && (
          <div className={styles.pendingBanner}>
            <AlertTriangle size={24} className={styles.pendingBannerIcon} />
            <div className={styles.pendingBannerContent}>
              <span className={styles.pendingBannerTitle}>Account Pending Approval</span>
              <span className={styles.pendingBannerText}>
                Your account has been created but you don&apos;t have access to any modules yet.
                Please contact your administrator to request access.
              </span>
            </div>
          </div>
        )}

        {/* Continue Banner - hidden for pending approval users */}
        {lastVisitedModule && !isPendingApproval && (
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
          checkLicense={(moduleId) => licenseLoading ? true : isLicensed(moduleId)}
          checkRoleAccess={hasRoleAccess}
          getModuleState={getModuleState}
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