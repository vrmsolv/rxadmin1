/**
 * Login Page (Refactored)
 * 
 * Location: src/features/auth/pages/Login.tsx
 * 
 * ✅ IMPROVEMENTS:
 * - Uses shared AuthLayout component
 * - Uses shared validation utilities
 * - Full accessibility (WCAG 2.1 AA)
 * - Caps Lock warning
 * - Auto-focus email field
 * - Password only clears after failed submit
 * - User-friendly error messages
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { authService } from '../../services/authService';
import { useAuth } from '../../contexts/AuthContext';
import { validateEmail } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { useCapsLock } from '../../components/auth/CapsLockWarning';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

const Login: React.FC = () => {
  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  
  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);

  // Refs
  const emailInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const location = useLocation();
  const { setPendingToken, setToken } = useAuth();
  const isCapsLockOn = useCapsLock();
  const { toasts, showSuccess, showError, removeToast } = useToast();

  // Clear tokens on mount & auto-focus email
  useEffect(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('pendingToken');
    emailInputRef.current?.focus();
  }, []);

  // Check for success message from registration
  useEffect(() => {
    const state = location.state as { message?: string; type?: string } | null;
    if (state?.message && state?.type === 'success') {
      showSuccess(state.message);
      // Clear the state to prevent showing message on refresh
      window.history.replaceState({}, document.title);
    }
  }, [location.state, showSuccess]);

  // Check for session expired query param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('sessionExpired') === 'true') {
      showError('Session expired. Please log in again.');
      // Clear the query param to prevent showing message on refresh
      window.history.replaceState({}, document.title, '/login');
    }
  }, [showError]);

  /**
   * Handle email input change
   */
  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(e.target.value);
    if (emailError) setEmailError('');
  };

  /**
   * Handle email blur - validate
   */
  const handleEmailBlur = () => {
    if (email.trim()) {
      const result = validateEmail(email);
      if (!result.valid) {
        setEmailError(result.error || '');
      }
    }
  };

  /**
   * Handle password input change
   * Note: Password is NOT cleared here - only on failed submit
   */
  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPassword(e.target.value);
    if (passwordError) setPasswordError('');
  };

  /**
   * Handle form submission
   */
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    // Reset errors
    let valid = true;
    setEmailError('');
    setPasswordError('');

    // Validate email
    if (!email.trim()) {
      setEmailError('Email is required');
      valid = false;
    } else {
      const emailResult = validateEmail(email);
      if (!emailResult.valid) {
        setEmailError(emailResult.error || '');
        valid = false;
      }
    }

    // Validate password
    if (!password.trim()) {
      setPasswordError('Password is required');
      valid = false;
    }

    if (!valid) return;

    // Login API call
    setIsLoading(true);
    try {
      const result = await authService.login(email.trim(), password.trim());

      if (!result.success) {
        // Clear password on failed login attempt
        setPassword('');
        // Show appropriate error message
        const errorMsg = result.error || 'Invalid email or password';
        // Don't show "session expired" for login failures
        if (errorMsg.toLowerCase().includes('session') || errorMsg.toLowerCase().includes('expired')) {
          setPasswordError('Invalid email or password');
          showError('Invalid email or password');
        } else {
          setPasswordError(errorMsg);
          showError(errorMsg);
        }
        return;
      }

      // Handle MFA enrollment redirect
      if (result.requiresMfaEnrollment) {
        if (result.token) {
          setPendingToken(result.token);
        }
        navigate('/mfa/enroll', { replace: true });
        return;
      }

      // Handle MFA verification redirect
      if (result.requiresMfa) {
        if (result.token) {
          setPendingToken(result.token);
        }
        navigate('/mfa', { replace: true });
        return;
      }

      // Success - full authentication
      if (result.token) {
        setToken(result.token);
        showSuccess('Welcome back!');
        setTimeout(() => navigate('/modules', { replace: true }), 500);
      } else {
        setPasswordError('Login succeeded but no session was created. Please try again.');
      }
    } catch (err) {
      console.error('Login error:', err);
      setPassword(''); // Clear password on error
      setPasswordError('Unable to connect. Please check your internet connection.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome Back"
      subtitle="Enter your email and password to access your account"
      compact={true}
      variant="login"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Login Form */}
      <form 
        onSubmit={handleLogin} 
        className={styles.formContainer} 
        noValidate
        aria-label="Login form"
      >
        {/* Email Input */}
        <div className={styles.inputGroup}>
          <label htmlFor="email" className={styles.inputLabel}>
            Email
          </label>
          <div className={styles.inputWrapper}>
            <input
              ref={emailInputRef}
              id="email"
              type="email"
              placeholder="Enter your email"
              value={email}
              onChange={handleEmailChange}
              onBlur={handleEmailBlur}
              className={`${styles.styledInput} ${emailError ? styles.error : ''}`}
              disabled={isLoading}
              aria-invalid={!!emailError}
              aria-describedby={emailError ? 'email-error' : undefined}
              aria-required="true"
              autoComplete="email"
            />
          </div>
          {emailError && (
            <p id="email-error" className={styles.errorMessage} role="alert">
              {emailError}
            </p>
          )}
        </div>

        {/* Password Input */}
        <div className={styles.inputGroup}>
          <label htmlFor="password" className={styles.inputLabel}>
            Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              value={password}
              onChange={handlePasswordChange}
              onFocus={() => setIsPasswordFocused(true)}
              onBlur={() => setIsPasswordFocused(false)}
              className={`${styles.styledInput} ${passwordError ? styles.error : ''}`}
              disabled={isLoading}
              aria-invalid={!!passwordError}
              aria-describedby={passwordError ? 'password-error' : undefined}
              aria-required="true"
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className={styles.passwordToggle}
              disabled={isLoading}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>
          {passwordError && (
            <p id="password-error" className={styles.errorMessage} role="alert">
              {passwordError}
            </p>
          )}
          {/* Caps Lock Warning - inline */}
          {isCapsLockOn && isPasswordFocused && (
            <div className={styles.capsLockWarning}>
              ⚠️ Caps Lock is on
            </div>
          )}
        </div>

        {/* Forgot Password Link */}
        <div className={`${styles.formExtras} ${styles.formExtrasLogin}`}>
          <Link to="/forgot-password" className={styles.link}>
            Forgot Password?
          </Link>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className={`${styles.primaryButton} ${styles.loginButtonMargin}`}
          disabled={isLoading}
          aria-busy={isLoading}
        >
          {isLoading ? (
            <div className={styles.loadingContent}>
              <div className={styles.spinner} aria-hidden="true" />
              <span>Signing in...</span>
            </div>
          ) : (
            'Login'
          )}
        </button>

        {/* Register Link */}
        <p className={styles.footerLink}>
          Don't have an account?{' '}
          <Link to="/register">Register here</Link>
        </p>
      </form>

      {/* Screen reader announcement for loading */}
      {isLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          Signing in, please wait
        </div>
      )}
    </AuthLayout>
  );
};

export default Login;