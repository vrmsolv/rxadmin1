/**
 * Protected Route Component
 * 
 * Guards routes requiring authentication, licensing, and/or specific roles.
 * 
 * Location: src/shared/components/ProtectedRoute.tsx
 * 
 * ============================================================================
 * ACCESS CONTROL LAYERS
 * ============================================================================
 * 1. Authentication - Must be logged in (or MFA pending for MFA routes)
 * 2. License - Must have license for the module (if requiredLicense specified)
 * 3. Role - Must have required role (if requiredRole specified)
 * 
 * ============================================================================
 * USAGE
 * ============================================================================
 * ```tsx
 * // Auth only
 * <ProtectedRoute>
 *   <ModuleLanding />
 * </ProtectedRoute>
 * 
 * // Auth + License
 * <ProtectedRoute requiredLicense="RxAsset">
 *   <AssetDashboard />
 * </ProtectedRoute>
 * 
 * // Auth + License + Role
 * <ProtectedRoute requiredLicense="RxAdmin" requiredRole="admin">
 *   <AdminDashboard />
 * </ProtectedRoute>
 * ```
 * 
 * ============================================================================
 * FIXES (V2)
 * ============================================================================
 * - Uses navigate() instead of window.location.href
 * - Better accessibility (aria-live)
 * - CSS Modules for scoped styling
 * - Simplified role check (role only, not client_id)
 * - Added license checking via LicenseContext
 */

import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useLicense } from '../../contexts/LicenseContext';
import styles from './ProtectedRoute.module.css';

// ============================================================================
// TYPES
// ============================================================================

interface ProtectedRouteProps {
  children: React.ReactNode;
  /**
   * Required license for this route
   * Module name (e.g., "RxAsset", "RxAdmin")
   */
  requiredLicense?: string;
  /**
   * Required role for this route
   * - 'admin': Only users with role === 'admin'
   */
  requiredRole?: 'admin';
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

/**
 * ProtectedRoute
 * 
 * Access control flow:
 * 1. Check authentication (redirect to login if not)
 * 2. Check license if requiredLicense specified
 * 3. Check role if requiredRole specified
 * 4. Render children if all checks pass
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredLicense,
  requiredRole,
}) => {
  const { isAuthenticated, isMfaPending, loading: authLoading, user } = useAuth();
  const { isLicensed, loading: licenseLoading } = useLicense();
  const location = useLocation();
  const navigate = useNavigate();

  const currentPath = location.pathname;
  const allowedMfaPaths = ['/mfa', '/mfa/enroll'];

  // ============================================================================
  // LOADING STATE
  // ============================================================================
  
  if (authLoading || (isAuthenticated && licenseLoading)) {
    return (
      <div className={styles.loading} role="status" aria-live="polite">
        <span>Loading...</span>
      </div>
    );
  }

  // ============================================================================
  // AUTHENTICATION CHECK
  // ============================================================================

  if (!isAuthenticated) {
    // Allow MFA-pending users to access only MFA paths
    if (isMfaPending && allowedMfaPaths.includes(currentPath)) {
      return <>{children}</>;
    }
    // Redirect unauthenticated users to login
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // ============================================================================
  // LICENSE CHECK
  // ============================================================================

  if (requiredLicense && !isLicensed(requiredLicense)) {
    return (
      <AccessDenied 
        type="license"
        module={requiredLicense}
        onNavigate={() => navigate('/modules')} 
      />
    );
  }

  // ============================================================================
  // ROLE CHECK
  // ============================================================================

  if (requiredRole) {
    const userRole = user?.role?.toLowerCase() || '';

    // Check admin access - requires role === 'admin' or 'superadmin'
    if (requiredRole === 'admin' && userRole !== 'admin' && userRole !== 'superadmin') {
      return (
        <AccessDenied 
          type="role"
          role="admin"
          onNavigate={() => navigate('/modules')} 
        />
      );
    }
  }

  // ============================================================================
  // ALL CHECKS PASSED
  // ============================================================================

  return <>{children}</>;
};

// ============================================================================
// ACCESS DENIED COMPONENT
// ============================================================================

interface AccessDeniedProps {
  type: 'license' | 'role';
  module?: string;
  role?: string;
  onNavigate: () => void;
}

const AccessDenied: React.FC<AccessDeniedProps> = ({ type, module, role, onNavigate }) => {
  const getMessage = () => {
    if (type === 'license') {
      return `Your organization does not have a license for ${module || 'this module'}.`;
    }
    if (type === 'role') {
      return `You need ${role || 'elevated'} privileges to access this page.`;
    }
    return 'You do not have permission to access this page.';
  };

  const getTitle = () => {
    if (type === 'license') {
      return 'License Required';
    }
    return 'Access Denied';
  };

  return (
    <div className={styles.accessDeniedContainer}>
      <h1>{getTitle()}</h1>
      <p>{getMessage()}</p>
      <button
        onClick={onNavigate}
        className={styles.button}
        aria-label="Return to module selection"
      >
        Go to Modules
      </button>
    </div>
  );
};