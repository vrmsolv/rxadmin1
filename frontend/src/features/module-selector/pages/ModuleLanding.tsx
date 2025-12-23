/**
 * ModuleLanding Page Component
 * 
 * Main landing page after successful login where users select their desired module.
 * 
 * ============================================================================
 * PURPOSE
 * ============================================================================
 * Navigation hub where users:
 * - View all available modules based on their subscription
 * - Select a module to enter its dashboard
 * - Return here when switching between modules
 * - Continue to last visited module quickly
 * 
 * ============================================================================
 * USER FLOW
 * ============================================================================
 * Login â†’ MFA â†’ ModuleLanding â†’ Select Module â†’ Module Dashboard
 *                    â†‘                                    â†“
 *                    â””â”€â”€â”€â”€â”€â”€â”€â”€ Switch Module â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
 * 
 * ============================================================================
 * FEATURES
 * ============================================================================
 * - Dynamic module loading from backend API (or static fallback)
 * - User dropdown with Profile, Settings, Help, Logout
 * - Notifications dropdown (placeholder for backend integration)
 * - Last visited module tracking with "Continue" banner
 * - Time-based greeting (Good morning/afternoon/evening)
 * - Active/inactive module visual distinction
 * - Responsive layout for all screen sizes
 * - Proper error handling and loading states
 * 
 * ============================================================================
 * ARCHITECTURE DECISION (V2 Changes)
 * ============================================================================
 * âœ… USES AuthContext for user information
 *    - Single source of truth for user data
 *    - No duplicate JWT parsing
 *    - AuthContext handles token expiration automatically
 * 
 * âœ… USES useModules hook for module data
 *    - Fetches modules from backend API (when ready)
 *    - Falls back to static data during development
 *    - Handles loading/error states
 * 
 * âœ… Local storage for last visited module
 *    - Persists across sessions
 *    - Enables "Continue where you left off" feature
 * 
 * ============================================================================
 * PLACEHOLDER FEATURES (Awaiting Backend)
 * ============================================================================
 * - Notifications: UI complete, needs backend API
 * - Quick Stats on cards: Toggle via showStats prop, needs backend data
 * - Profile/Settings navigation: Needs routes to be created
 * 
 * @module pages/ModuleLanding
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/context/AuthContext';
import { useModules } from '../hooks/useModules';
import { ModuleGrid } from '../components/ModuleGrid';
import { ToastContainer, useToast } from '../../../modules/shared/components/Toast';
import type { Module, NotificationItem } from '../types/module.types';
import styles from './ModuleLanding.module.css';

// ============================================================================
// CONSTANTS
// ============================================================================

const LAST_VISITED_KEY = 'massrx_last_visited_module';

/**
 * PLACEHOLDER: Sample notifications
 * TODO: Replace with real API data when backend is ready
 */
const SAMPLE_NOTIFICATIONS: NotificationItem[] = [
  { id: 1, title: 'Work order approved', message: 'WO-1234 has been approved by Director', time: '5m ago', unread: true },
  { id: 2, title: 'Asset transfer complete', message: 'Transfer #789 completed successfully', time: '1h ago', unread: true },
  { id: 3, title: 'Maintenance reminder', message: 'Scheduled maintenance due tomorrow', time: '3h ago', unread: false },
];

// ============================================================================
// ICONS
// ============================================================================

const Icons = {
  Bell: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
      <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
    </svg>
  ),
  ChevronDown: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  ),
  User: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
      <circle cx="12" cy="7" r="4"></circle>
    </svg>
  ),
  Settings: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3"></circle>
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
    </svg>
  ),
  Help: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
      <line x1="12" y1="17" x2="12.01" y2="17"></line>
    </svg>
  ),
  Logout: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
      <polyline points="16 17 21 12 16 7"></polyline>
      <line x1="21" y1="12" x2="9" y2="12"></line>
    </svg>
  ),
  Clock: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <polyline points="12 6 12 12 16 14"></polyline>
    </svg>
  ),
  Arrow: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12"></line>
      <polyline points="12 5 19 12 12 19"></polyline>
    </svg>
  ),
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Get time-based greeting
 */
const getGreeting = (): string => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

/**
 * Get user initials from name or email
 */
const getInitials = (user: { email?: string; firstName?: string; lastName?: string } | null): string => {
  if (!user) return 'U';
  if (user.firstName && user.lastName) {
    return `${user.firstName[0]}${user.lastName[0]}`.toUpperCase();
  }
  if (user.email) {
    return user.email.substring(0, 2).toUpperCase();
  }
  return 'U';
};

/**
 * Get display name from user object
 */
const getDisplayName = (user: { email?: string; firstName?: string; lastName?: string } | null): string => {
  if (!user) return 'User';
  if (user.firstName) return user.firstName;
  if (user.email) return user.email.split('@')[0];
  return 'User';
};

// ============================================================================
// CUSTOM HOOK: Dropdown
// ============================================================================

const useDropdown = () => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return { isOpen, setIsOpen, ref };
};

// ============================================================================
// NOTIFICATION DROPDOWN COMPONENT
// ============================================================================

interface NotificationDropdownProps {
  notifications: NotificationItem[];
}

const NotificationDropdown: React.FC<NotificationDropdownProps> = ({ notifications }) => {
  const { isOpen, setIsOpen, ref } = useDropdown();
  const unreadCount = notifications.filter(n => n.unread).length;

  return (
    <div className={styles.dropdownContainer} ref={ref}>
      <button 
        className={styles.iconButton}
        onClick={() => setIsOpen(!isOpen)}
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={isOpen}
      >
        <Icons.Bell />
        {unreadCount > 0 && <span className={styles.notificationBadge}>{unreadCount}</span>}
      </button>

      {isOpen && (
        <div className={styles.dropdownMenu}>
          <div className={styles.dropdownHeader}>
            <span className={styles.dropdownTitle}>Notifications</span>
            {unreadCount > 0 && (
              <button className={styles.markReadBtn}>Mark all read</button>
            )}
          </div>
          <div className={styles.notificationsList}>
            {notifications.map(notif => (
              <div key={notif.id} className={`${styles.notificationItem} ${notif.unread ? styles.unread : ''}`}>
                <div className={styles.notificationDot} />
                <div className={styles.notificationContent}>
                  <span className={styles.notificationTitle}>{notif.title}</span>
                  <span className={styles.notificationMessage}>{notif.message}</span>
                  <span className={styles.notificationTime}>{notif.time}</span>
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
  );
};

// ============================================================================
// USER DROPDOWN COMPONENT
// ============================================================================

interface UserDropdownProps {
  user: { email?: string; firstName?: string; lastName?: string; role?: string; organization?: string } | null;
  onLogout: () => void;
  onNavigate: (path: string) => void;
}

const UserDropdown: React.FC<UserDropdownProps> = ({ user, onLogout, onNavigate }) => {
  const { isOpen, setIsOpen, ref } = useDropdown();
  const initials = getInitials(user);

  const menuItems = [
    { icon: <Icons.User />, label: 'Profile', action: () => onNavigate('/profile') },
    { icon: <Icons.Settings />, label: 'Settings', action: () => onNavigate('/settings') },
    { icon: <Icons.Help />, label: 'Help & Support', action: () => onNavigate('/help') },
    { type: 'divider' as const },
    { icon: <Icons.Logout />, label: 'Logout', action: onLogout, danger: true },
  ];

  return (
    <div className={styles.dropdownContainer} ref={ref}>
      <button 
        className={styles.userMenuTrigger}
        onClick={() => setIsOpen(!isOpen)}
        aria-label="User menu"
        aria-expanded={isOpen}
      >
        <div className={styles.userAvatar}>{initials}</div>
        <div className={styles.userInfoBrief}>
          <span className={styles.userName}>
            {user?.firstName && user?.lastName 
              ? `${user.firstName} ${user.lastName}` 
              : user?.email?.split('@')[0] || 'User'}
          </span>
          <span className={styles.userRole}>{user?.role || 'User'}</span>
        </div>
        <Icons.ChevronDown />
      </button>

      {isOpen && (
        <div className={`${styles.dropdownMenu} ${styles.userMenu}`}>
          <div className={styles.userMenuHeader}>
            <div className={`${styles.userAvatar} ${styles.large}`}>{initials}</div>
            <div className={styles.userDetails}>
              <span className={styles.userFullname}>
                {user?.firstName && user?.lastName 
                  ? `${user.firstName} ${user.lastName}` 
                  : 'User'}
              </span>
              <span className={styles.userEmail}>{user?.email || ''}</span>
              <span className={styles.userOrg}>{user?.organization || ''}</span>
            </div>
          </div>
          <div className={styles.dropdownDivider} />
          <div className={styles.menuItems}>
            {menuItems.map((item, idx) => 
              item.type === 'divider' ? (
                <div key={idx} className={styles.dropdownDivider} />
              ) : (
                <button
                  key={idx}
                  className={`${styles.menuItem} ${item.danger ? styles.danger : ''}`}
                  onClick={() => { item.action(); setIsOpen(false); }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// CONTINUE BANNER COMPONENT
// ============================================================================

interface ContinueBannerProps {
  module: Module;
  onClick: (module: Module) => void;
}

const ContinueBanner: React.FC<ContinueBannerProps> = ({ module, onClick }) => {
  return (
    <div 
      className={styles.continueBanner}
      style={{ '--banner-color': module.color } as React.CSSProperties}
      onClick={() => onClick(module)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(module);
        }
      }}
    >
      <div className={styles.continueContent}>
        <Icons.Clock />
        <div className={styles.continueText}>
          <span className={styles.continueLabel}>Continue where you left off</span>
          <span className={styles.continueModule}>{module.name}</span>
        </div>
      </div>
      <div className={styles.continueAction}>
        <span>Open</span>
        <Icons.Arrow />
      </div>
    </div>
  );
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

const ModuleLanding: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { modules, isLoading, error, refetch } = useModules();
  const { toasts, showWarning, removeToast } = useToast();
  
  // Last visited module tracking
  const [lastVisitedId, setLastVisitedId] = useState<string | null>(() => {
    return localStorage.getItem(LAST_VISITED_KEY);
  });

  /**
   * PLACEHOLDER: Quick stats toggle
   * Set to false to hide quick stats on cards
   * TODO: Remove or make configurable based on team decision
   */
  const showStats = true;

  /**
   * Sort modules: Active first, then by displayOrder
   */
  const sortedModules = useMemo(() => {
    return [...modules].sort((a, b) => {
      // Active modules first
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (a.status !== 'active' && b.status === 'active') return 1;
      // Then by displayOrder
      return (a.displayOrder || 0) - (b.displayOrder || 0);
    });
  }, [modules]);

  /**
   * Get the last visited module if it exists and is active
   */
  const lastVisitedModule = useMemo(() => {
    if (!lastVisitedId) return null;
    return modules.find(m => m.id === lastVisitedId && m.status === 'active') || null;
  }, [modules, lastVisitedId]);

  /**
   * Role hierarchy for access control (lowest to highest)
   */
  const ROLE_HIERARCHY = ['technician', 'manager', 'director', 'admin'];

  /**
   * Check if user has sufficient role level
   * For admin access: BOTH client_id === 'admin' AND role === 'admin' required
   */
  const hasRoleAccess = useCallback((requiredRole: string): boolean => {
    const userRole = user?.role?.toLowerCase() || '';
    const userClientId = user?.client_id?.toLowerCase() || '';
    const required = requiredRole.toLowerCase();
    
    // For admin access, require BOTH client_id AND role to be 'admin'
    if (required === 'admin') {
      return userClientId === 'admin' && userRole === 'admin';
    }
    
    // For other roles, use hierarchy check
    const userLevel = ROLE_HIERARCHY.indexOf(userRole);
    const requiredLevel = ROLE_HIERARCHY.indexOf(required);
    
    // User level must be >= required level
    return userLevel >= requiredLevel && userLevel !== -1;
  }, [user]);

  /**
   * Handle module selection
   */
  const handleModuleClick = useCallback((module: Module) => {
    if (module.status === 'active') {
      // Check role-based access (hierarchical)
      if (module.requiredRole && !hasRoleAccess(module.requiredRole)) {
        console.log('[ModuleLanding] Access denied - requires role:', module.requiredRole);
        showWarning(`Access Denied: ${module.name} requires ${module.requiredRole} privileges. Please contact your administrator.`);
        return;
      }
      
      // Save as last visited
      localStorage.setItem(LAST_VISITED_KEY, module.id);
      setLastVisitedId(module.id);
      
      console.log('[ModuleLanding] Navigating to module:', module.name);
      navigate(module.route);
    } else {
      console.log('[ModuleLanding] Module inactive, cannot navigate:', module.name);
    }
  }, [navigate, hasRoleAccess, showWarning]);

  /**
   * Handle user logout
   */
  const handleLogout = useCallback(() => {
    console.log('[ModuleLanding] User logging out');
    localStorage.removeItem(LAST_VISITED_KEY);
    logout();
    navigate('/login', { replace: true });
  }, [logout, navigate]);

  /**
   * Handle navigation from user dropdown
   * TODO: Implement these routes
   */
  const handleNavigate = useCallback((path: string) => {
    console.log('[ModuleLanding] Navigate to:', path);
    // TODO: Uncomment when routes are ready
    // navigate(path);
    alert(`Navigation to ${path} - Route not yet implemented`);
  }, []);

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

          {/* Header Actions */}
          <div className={styles.headerActions}>
            <NotificationDropdown notifications={SAMPLE_NOTIFICATIONS} />
            <UserDropdown 
              user={user} 
              onLogout={handleLogout}
              onNavigate={handleNavigate}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className={styles.mainContent}>
        {/* Welcome Section */}
        <section className={styles.welcomeSection}>
          <h1 className={styles.welcomeGreeting}>
            {getGreeting()}, <span className={styles.welcomeName}>{getDisplayName(user)}</span>
          </h1>
          <p className={styles.welcomeSubtitle}>
            Select a module to continue your healthcare management workflow
          </p>
        </section>

        {/* Continue Banner */}
        {lastVisitedModule && (
          <ContinueBanner 
            module={lastVisitedModule} 
            onClick={handleModuleClick}
          />
        )}

        {/* Module Grid */}
        <ModuleGrid
          modules={sortedModules}
          onModuleClick={handleModuleClick}
          isLoading={isLoading}
          error={error}
          onRetry={refetch}
          lastVisitedId={lastVisitedId || undefined}
          showStats={showStats}
        />
      </main>
      
      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </div>
  );
};

export default ModuleLanding;

/**
 * ============================================================================
 * FUTURE ENHANCEMENTS
 * ============================================================================
 * 
 * When backend API is ready:
 * 1. moduleService will automatically fetch user's subscribed modules
 * 2. Only subscribed modules will appear (filtered by backend)
 * 3. No code changes needed in this file!
 * 
 * Potential future features:
 * - Module search/filter
 * - Favorites/recently used modules
 * - Module usage analytics
 * - Quick actions for each module
 * 
 * ============================================================================
 */