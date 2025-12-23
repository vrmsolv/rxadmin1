/**
 * Protected Route Component
 * Guards routes requiring authentication and/or specific roles
 * 
 * Location: src/shared/components/ProtectedRoute.tsx
 * 
 * âœ… FIXES:
 * - Uses navigate() instead of window.location.href
 * - Better accessibility (aria-live)
 * - CSS Modules for scoped styling
 */
import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/context/AuthContext';
import styles from './ProtectedRoute.module.css';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: 'admin' | 'director' | 'user';
}

/**
 * ProtectedRoute
 * - Allows only authenticated users to access protected routes.
 * - MFA pending users can only access MFA routes.
 * - Unauthenticated users are redirected to login.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredRole,
}) => {
  const { isAuthenticated, isMfaPending, loading, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const currentPath = location.pathname;
  const allowedMfaPaths = ['/mfa', '/mfa/enroll'];

  // Loading state
  if (loading) {
    return (
      <div className={styles.loading} role="status" aria-live="polite">
        <span>Loading...</span>
      </div>
    );
  }

  // Allow MFA-pending users to access only MFA paths
  if (!isAuthenticated) {
    if (isMfaPending && allowedMfaPaths.includes(currentPath)) {
      return <>{children}</>;
    }
    // Redirect unauthenticated users to login
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Role-based access control
  if (requiredRole) {
    const userRole = user?.role?.toLowerCase() || '';
    const userClientId = user?.client_id?.toLowerCase() || '';
    
    // Role hierarchy for access control (lowest to highest)
    const ROLE_HIERARCHY = ['technician', 'manager', 'director', 'admin'];

    // Check admin access - require BOTH client_id AND role to be 'admin'
    if (requiredRole === 'admin') {
      const isAdmin = userClientId === 'admin' && userRole === 'admin';
      if (!isAdmin) {
        return <AccessDenied role="admin" onNavigate={() => navigate('/dashboard')} />;
      }
    }

    // Check director access - hierarchical (admin can also access)
    if (requiredRole === 'director') {
      const isAdmin = userClientId === 'admin' && userRole === 'admin';
      const isDirectorOrAbove = ROLE_HIERARCHY.indexOf(userRole) >= ROLE_HIERARCHY.indexOf('director');
      if (!isAdmin && !isDirectorOrAbove) {
        return <AccessDenied role="director" onNavigate={() => navigate('/dashboard')} />;
      }
    }
  }

  // Fully authenticated and authorized
  return <>{children}</>;
};

// ===== ACCESS DENIED COMPONENT =====

interface AccessDeniedProps {
  role: string;
  onNavigate: () => void;
}

const AccessDenied: React.FC<AccessDeniedProps> = ({ role, onNavigate }) => {
  const roleText = role === 'admin' ? 'admin' : 'director or admin';

  return (
    <div className={styles.accessDeniedContainer}>
      <h1>Access Denied</h1>
      <p>You need {roleText} privileges to access this page.</p>
      <button
        onClick={onNavigate}
        className={styles.button}
        aria-label="Return to dashboard"
      >
        Go to Dashboard
      </button>
    </div>
  );
};