/**
 * MassRx Core - App Component
 * 
 * Root component with routing for authentication and module landing pages.
 * 
 * @module App
 * @since 1.0.0
 */

import { Routes, Route, Navigate } from 'react-router-dom';

// Auth pages
import Login from '@pages/auth/Login';
import Register from '@pages/auth/Register';
import ForgotPassword from '@pages/auth/ForgotPassword';
import ResetPassword from '@pages/auth/ResetPassword';
import MFA from '@pages/auth/MFA';
import MFAEnroll from '@pages/auth/MFAEnroll';

// Module pages
import ModuleLanding from '@pages/modules/ModuleLanding';

// Admin pages
import AdminLayout from '@components/admin/AdminLayout';

// Common components
import { ProtectedRoute } from '@components/common/ProtectedRoute';

// ============================================================================
// APP COMPONENT
// ============================================================================

function App() {
  return (
    <Routes>
      {/* ================================================================
          PUBLIC ROUTES - No authentication required
          ================================================================ */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* ================================================================
          AUTH FLOW ROUTES - Partial authentication (during MFA)
          ================================================================ */}
      <Route path="/mfa" element={<MFA />} />
      <Route path="/mfa/enroll" element={<MFAEnroll />} />
      
      {/* ================================================================
          PROTECTED ROUTES - Full authentication required
          ================================================================ */}
      <Route
        path="/modules"
        element={
          <ProtectedRoute>
            <ModuleLanding />
          </ProtectedRoute>
        }
      />

      {/* ================================================================
          ADMIN ROUTES - Admin role required
          ================================================================ */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute requiredRole="admin">
            <AdminLayout />
          </ProtectedRoute>
        }
      />

      {/* ================================================================
          REDIRECTS
          ================================================================ */}
      {/* Root redirects to login */}
      <Route path="/" element={<Navigate to="/login" replace />} />
      
      {/* Catch-all redirects to login */}
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

export default App;