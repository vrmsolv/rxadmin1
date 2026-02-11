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
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { authService, OAuthProviderData } from '../../services/authService';
import { useAuth } from '../../contexts/AuthContext';
import { validateEmail, VALIDATION_LIMITS } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { useCapsLock } from '../../components/auth/CapsLockWarning';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

/**
 * Returns an icon for the given SSO provider.
 * Matches on provider_id substring (e.g. "google_sso" → Google icon).
 * Falls back to a generic login icon for unrecognized providers.
 */
const getProviderIcon = (providerId: string): React.ReactNode => {
  const id = providerId.toLowerCase();

  if (id.includes('google')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="white"/>
        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="white"/>
        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="white"/>
        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="white"/>
      </svg>
    );
  }

  if (id.includes('azure') || id.includes('microsoft') || id.includes('entra')) {
    return (
      <svg width="20" height="20" viewBox="0 0 23 23" fill="white" aria-hidden="true">
        <rect x="0" y="0" width="10.5" height="10.5" />
        <rect x="12.5" y="0" width="10.5" height="10.5" />
        <rect x="0" y="12.5" width="10.5" height="10.5" />
        <rect x="12.5" y="12.5" width="10.5" height="10.5" />
      </svg>
    );
  }

  if (id.includes('okta')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="white" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="none" stroke="white" strokeWidth="2.5" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    );
  }

  // Generic fallback icon for unknown providers
  return <LogIn size={20} color="white" aria-hidden="true" />;
};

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

  // OAuth2 state
  const [oauthProviders, setOauthProviders] = useState<OAuthProviderData[]>([]);

  // Refs
  const emailInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const location = useLocation();
  const { setAuthenticated, setMfaPending } = useAuth();
  const isCapsLockOn = useCapsLock();
  const { toasts, showSuccess, showError, showWarning, removeToast } = useToast();

  // Clear legacy localStorage items on mount & auto-focus email
  // Note: Auth is now via HttpOnly cookie, but we clear localStorage for migration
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

  // Check for session expired, idle timeout, or OAuth error query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('sessionExpired') === 'true') {
      showError('Session expired. Please log in again.');
      window.history.replaceState({}, document.title, '/login');
    } else if (params.get('idleTimeout') === 'true') {
      showError('You were logged out due to inactivity. Please log in again.');
      window.history.replaceState({}, document.title, '/login');
    } else if (params.get('oauth_error')) {
      showError(`Login failed: ${decodeURIComponent(params.get('oauth_error')!)}`);
      window.history.replaceState({}, document.title, '/login');
    }
  }, [showError]);

  // Fetch available OAuth2 providers on mount
  useEffect(() => {
    const fetchProviders = async () => {
      const result = await authService.getOAuthProviders();
      if (result.success && result.providers.length > 0) {
        setOauthProviders(result.providers);
      }
    };
    fetchProviders();
  }, []);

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

      // Handle password expired - redirect to reset password page
      if (result.passwordExpired && result.resetToken) {
        navigate('/reset-password', {
          replace: true,
          state: { resetToken: result.resetToken, expired: true }
        });
        return;
      }

      if (!result.success) {
        // Clear password on failed login attempt
        setPassword('');
        const errorMsg = result.error || 'Invalid email or password';

        // Account inactive — show warning, not a field error
        if (errorMsg.toLowerCase().includes('inactive')) {
          showWarning('Your account is inactive. Contact your administrator.');
          return;
        }

        // SSO-only account trying local login
        if (errorMsg.toLowerCase().includes('sso')) {
          showWarning(errorMsg);
          return;
        }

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
      // Backend sets pending_user_email cookie, frontend just navigates
      if (result.requiresMfaEnrollment) {
        setMfaPending();
        navigate('/mfa/enroll', { replace: true });
        return;
      }

      // Handle MFA verification redirect
      // Backend sets pending_user_email cookie, frontend just navigates
      if (result.requiresMfa) {
        setMfaPending();
        navigate('/mfa', { replace: true });
        return;
      }

      // Success - full authentication (no MFA required)
      // Backend sets HttpOnly cookie, we just track expiresAt for UI
      if (result.success) {
        setAuthenticated(result.expiresAt);
        showSuccess('Welcome back!');

        // Show password expiration warning if present
        if (result.passwordWarning) {
          // Show warning after a brief delay so it appears after "Welcome back!"
          setTimeout(() => {
            showWarning(result.passwordWarning!);
          }, 1000);
        }

        setTimeout(() => navigate('/modules', { replace: true }), 500);
      } else {
        setPasswordError('Login succeeded but no session was created. Please try again.');
      }
    } catch (err) {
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
              maxLength={VALIDATION_LIMITS.EMAIL_MAX}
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
              maxLength={VALIDATION_LIMITS.PASSWORD_MAX}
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

        {/* OAuth2/SSO Provider Buttons */}
        {oauthProviders.length > 0 && (
          <>
            <div className={styles.divider}>
              <div className={styles.dividerLine} />
              <span className={styles.dividerText}>or</span>
              <div className={styles.dividerLine} />
            </div>
            {oauthProviders.map((provider) => (
              <a
                key={provider.provider_id}
                href={`${import.meta.env.VITE_API_URL || '/core-api/v1'}/auth/oauth2/authorize?provider_id=${encodeURIComponent(provider.provider_id)}`}
                className={styles.ssoButton}
                aria-label={`Sign in with ${provider.display_name}`}
              >
                <span className={styles.ssoIcon}>
                  {getProviderIcon(provider.provider_id)}
                </span>
                Sign in with {provider.display_name}
              </a>
            ))}
          </>
        )}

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