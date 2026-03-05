/**
 * Reset/Change Password Page (Multi-purpose)
 *
 * Handles three scenarios:
 * 1. Forgot password: User clicked reset link in email (token in URL)
 * 2. Expired password: User's password expired during login (token in state)
 * 3. Normal change: Logged-in user wants to change password (no token, requires current password)
 *
 * The mode is auto-detected based on:
 * - URL has ?token= → forgot password mode
 * - State has resetToken → expired password mode
 * - State has changePassword → normal change mode
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { authService } from '../../services/authService';
import { validatePasswordMatch, checkPasswordStrength, VALIDATION_LIMITS } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { PasswordStrengthIndicator } from '../../components/auth/PasswordStrengthIndicator';
import { CapsLockWarning, useCapsLock } from '../../components/auth/CapsLockWarning';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

// State from navigation
interface LocationState {
  resetToken?: string;
  expired?: boolean;
  changePassword?: boolean; // Normal change mode (logged-in user)
}

type Mode = 'forgot' | 'expired' | 'change';

const ResetPassword: React.FC = () => {
  // Get state from navigation
  const location = useLocation();
  const state = location.state as LocationState | null;

  // Determine mode
  const [mode, setMode] = useState<Mode>('forgot');

  // Form state
  const [token, setToken] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [currentPasswordError, setCurrentPasswordError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [tokenError, setTokenError] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isCurrentPasswordFocused, setIsCurrentPasswordFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [isConfirmPasswordFocused, setIsConfirmPasswordFocused] = useState(false);

  // Refs
  const firstInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const isCapsLockOn = useCapsLock();
  const { toasts, showSuccess, showError, removeToast } = useToast();

  // Determine mode and extract token
  useEffect(() => {
    // Check for normal change mode (from navigation state)
    if (state?.changePassword) {
      setMode('change');
      setTimeout(() => firstInputRef.current?.focus(), 100);
      return;
    }

    // Check for expired password mode (token in state)
    if (state?.resetToken) {
      setMode('expired');
      setToken(state.resetToken);
      setTimeout(() => firstInputRef.current?.focus(), 100);
      return;
    }

    // Check for forgot password mode (token in URL)
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('token');

    if (tokenParam) {
      setMode('forgot');
      setToken(tokenParam);
      setTimeout(() => firstInputRef.current?.focus(), 100);
    } else {
      // No token found - show error for forgot mode
      setTokenError('Invalid or missing reset link. Please request a new password reset.');
    }
  }, [state]);

  /**
   * Handle password change
   */
  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newPassword = e.target.value;
    setPassword(newPassword);
    if (passwordError) setPasswordError('');

    // Re-validate confirm password if it has a value
    if (confirmPassword) {
      if (confirmPassword !== newPassword) {
        setConfirmPasswordError('Passwords do not match');
      } else {
        setConfirmPasswordError('');
      }
    }
  };

  /**
   * Handle confirm password change
   */
  const handleConfirmPasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newConfirmPassword = e.target.value;
    setConfirmPassword(newConfirmPassword);
    if (confirmPasswordError) setConfirmPasswordError('');

    // Validate match immediately
    if (newConfirmPassword && newConfirmPassword !== password) {
      setConfirmPasswordError('Passwords do not match');
    }
  };

  /**
   * Handle back navigation
   */
  const handleBack = () => {
    if (mode === 'change') {
      navigate(-1); // Go back to previous page
    } else {
      navigate('/login', { replace: true });
    }
  };

  /**
   * Handle form submission
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Reset errors
    setCurrentPasswordError('');
    setPasswordError('');
    setConfirmPasswordError('');

    // Validate current password (only for change mode)
    if (mode === 'change' && !currentPassword.trim()) {
      setCurrentPasswordError('Current password is required');
      return;
    }

    // Validate new password strength
    if (!password.trim()) {
      setPasswordError('Password is required');
      return;
    }

    const strength = checkPasswordStrength(password);
    if (!strength.isStrong) {
      setPasswordError(`Password needs: ${strength.unmetRequirements[0]}`);
      return;
    }

    // Validate password match
    const matchResult = validatePasswordMatch(password, confirmPassword);
    if (!matchResult.valid) {
      setConfirmPasswordError(matchResult.error || '');
      return;
    }

    // Validate token (for forgot/expired modes)
    if (mode !== 'change' && !token) {
      setTokenError('Invalid reset token. Please request a new password reset link.');
      return;
    }

    // API call based on mode
    setIsLoading(true);
    try {
      let result;

      if (mode === 'change') {
        // Normal change - use current password
        result = await authService.changePassword({
          currentPassword,
          newPassword: password,
        });
      } else if (mode === 'expired') {
        // Expired password - use reset token
        result = await authService.changePassword({
          resetToken: token,
          newPassword: password,
        });
      } else {
        // Forgot password - use standard reset
        result = await authService.resetPassword(token, password);
      }

      if (result.success) {
        setIsSuccess(true);
        showSuccess('Password updated successfully!');

        if (mode === 'change') {
          // For normal change, go back after success
          setTimeout(() => navigate(-1), 2500);
        } else {
          // For forgot/expired, redirect to login
          setTimeout(() => navigate('/login', { replace: true }), 2500);
        }
      } else {
        // Handle specific errors
        if (result.error?.toLowerCase().includes('current password')) {
          setCurrentPasswordError(result.error);
        } else if (result.error?.toLowerCase().includes('expired') || result.error?.toLowerCase().includes('token')) {
          showError(mode === 'expired'
            ? 'Your session has expired. Please login again.'
            : 'This reset link has expired. Please request a new one.'
          );
          if (mode === 'expired') {
            setTimeout(() => navigate('/login', { replace: true }), 2000);
          }
        } else if (result.error?.toLowerCase().includes('used')) {
          showError('This reset link has already been used. Please request a new one.');
        } else {
          showError(result.error || 'Unable to change password. Please try again.');
        }
      }
    } catch {
      showError('Unable to connect. Please check your internet connection.');
    } finally {
      setIsLoading(false);
    }
  };

  // Get title and subtitle based on mode
  const getTitle = () => {
    switch (mode) {
      case 'expired': return 'Password Expired';
      case 'change': return 'Change Password';
      default: return 'Reset Password';
    }
  };

  const getSubtitle = () => {
    switch (mode) {
      case 'expired': return 'Your password has expired. Please set a new password to continue.';
      case 'change': return 'Enter your current password and choose a new one.';
      default: return 'Enter your new password below';
    }
  };

  const getInfoNote = () => {
    switch (mode) {
      case 'expired': return 'For security, passwords expire every 90 days.';
      case 'change': return 'Passwords expire every 90 days. Choose a strong password.';
      default: return 'This link is valid for 30 minutes. Passwords expire every 90 days.';
    }
  };

  // Success state
  if (isSuccess) {
    return (
      <AuthLayout
        title="Password Updated"
        subtitle="Your password has been changed successfully"
        compact={true}
        variant="resetPassword"
      >
        <ToastContainer toasts={toasts} onRemove={removeToast} />

        <div style={{ textAlign: 'center' }}>
          <div className={styles.successIcon} aria-hidden="true">
            &#10003;
          </div>

          <p style={{ color: '#666', marginBottom: '24px' }}>
            {mode === 'change'
              ? 'Your password has been changed.'
              : 'You can now use your new password to log in.'
            }
          </p>

          <p style={{ color: '#999', fontSize: '14px', marginBottom: '32px' }}>
            {mode === 'change' ? 'Returning...' : 'Redirecting to login...'}
          </p>

          <button
            onClick={handleBack}
            className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          >
            {mode === 'change' ? 'Go Back' : 'Go to Login'}
          </button>
        </div>
      </AuthLayout>
    );
  }

  // Token error state (only for forgot mode)
  if (tokenError && mode === 'forgot') {
    return (
      <AuthLayout
        title="Invalid Link"
        subtitle="This password reset link is not valid"
        compact={true}
        variant="resetPassword"
      >
        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              fontSize: '64px',
              marginBottom: '20px',
            }}
            aria-hidden="true"
          >
            &#9888;&#65039;
          </div>

          <p style={{ color: '#666', marginBottom: '24px' }} role="alert">
            {tokenError}
          </p>

          <button
            onClick={() => navigate('/forgot-password', { replace: true })}
            className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          >
            Request New Reset Link
          </button>

          <button
            onClick={handleBack}
            className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          >
            Back to Login
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={getTitle()}
      subtitle={getSubtitle()}
      compact={true}
      variant="resetPassword"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Password Form */}
      <form
        onSubmit={handleSubmit}
        className={styles.formContainer}
        noValidate
        aria-label="Change password form"
      >
        {/* Info Note */}
        <p className={styles.infoNote}>
          {getInfoNote()}
        </p>

        {/* Current Password Input (only for change mode) */}
        {mode === 'change' && (
          <div className={`${styles.inputGroup} ${styles.resetPasswordInputGroup}`}>
            <label htmlFor="currentPassword" className={styles.inputLabel}>
              Current Password
            </label>
            <div className={styles.inputWrapper}>
              <input
                ref={firstInputRef}
                id="currentPassword"
                type={showCurrentPassword ? 'text' : 'password'}
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (currentPasswordError) setCurrentPasswordError('');
                }}
                onFocus={() => setIsCurrentPasswordFocused(true)}
                onBlur={() => setIsCurrentPasswordFocused(false)}
                className={`${styles.styledInput} ${currentPasswordError ? styles.error : ''}`}
                disabled={isLoading}
                aria-invalid={!!currentPasswordError}
                aria-describedby={currentPasswordError ? 'currentPassword-error' : undefined}
                aria-required="true"
                autoComplete="current-password"
                maxLength={VALIDATION_LIMITS.PASSWORD_MAX}
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                className={styles.passwordToggle}
                disabled={isLoading}
                aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showCurrentPassword}
              >
                {showCurrentPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {currentPasswordError && (
              <p id="currentPassword-error" className={styles.errorMessage} role="alert">
                {currentPasswordError}
              </p>
            )}
            {/* Caps Lock Warning */}
            <CapsLockWarning show={isCapsLockOn && isCurrentPasswordFocused} />
          </div>
        )}

        {/* New Password Input */}
        <div className={`${styles.inputGroup} ${styles.resetPasswordInputGroup}`}>
          <label htmlFor="password" className={styles.inputLabel}>
            New Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              ref={mode !== 'change' ? firstInputRef : undefined}
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter new password"
              value={password}
              onChange={handlePasswordChange}
              onFocus={() => setIsPasswordFocused(true)}
              onBlur={() => setIsPasswordFocused(false)}
              className={`${styles.styledInput} ${passwordError ? styles.error : ''}`}
              disabled={isLoading}
              aria-invalid={!!passwordError}
              aria-describedby="password-requirements"
              aria-required="true"
              autoComplete="new-password"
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
          {/* Error message */}
          {passwordError && (
            <p className={styles.errorMessage} role="alert">
              {passwordError}
            </p>
          )}

          {/* Password Strength Indicator */}
          {password && isPasswordFocused && (
            <div id="password-requirements" className={styles.strengthIndicator}>
              <PasswordStrengthIndicator password={password} />
            </div>
          )}

          {/* Caps Lock Warning */}
          <CapsLockWarning show={isCapsLockOn && isPasswordFocused} />
        </div>

        {/* Confirm Password Input */}
        <div className={`${styles.inputGroup} ${styles.resetPasswordInputGroup}`}>
          <label htmlFor="confirmPassword" className={styles.inputLabel}>
            Confirm Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Confirm your new password"
              value={confirmPassword}
              onChange={handleConfirmPasswordChange}
              onFocus={() => setIsConfirmPasswordFocused(true)}
              onBlur={() => setIsConfirmPasswordFocused(false)}
              className={`${styles.styledInput} ${confirmPasswordError ? styles.error : ''}`}
              disabled={isLoading}
              aria-invalid={!!confirmPasswordError}
              aria-describedby={confirmPasswordError ? 'confirmPassword-error' : undefined}
              aria-required="true"
              autoComplete="new-password"
              maxLength={VALIDATION_LIMITS.PASSWORD_MAX}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className={styles.passwordToggle}
              disabled={isLoading}
              aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showConfirmPassword}
            >
              {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>
          {/* Error message */}
          {confirmPasswordError && (
            <p id="confirmPassword-error" className={styles.errorMessage} role="alert">
              {confirmPasswordError}
            </p>
          )}
          {/* Password Strength */}
          {confirmPassword && isConfirmPasswordFocused && (
            <div className={styles.strengthIndicator}>
              <PasswordStrengthIndicator password={confirmPassword} />
            </div>
          )}

          {/* Caps Lock Warning */}
          <CapsLockWarning show={isCapsLockOn && isConfirmPasswordFocused} />
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          disabled={isLoading}
          aria-busy={isLoading}
        >
          {isLoading ? (
            <div className={styles.loadingContent}>
              <div className={styles.spinner} aria-hidden="true" />
              <span>{mode === 'change' ? 'Changing...' : 'Resetting...'}</span>
            </div>
          ) : (
            mode === 'change' ? 'Change Password' : 'Reset Password'
          )}
        </button>

        {/* Back Button */}
        <button
          type="button"
          className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          onClick={handleBack}
          disabled={isLoading}
        >
          {mode === 'change' ? 'Cancel' : 'Back to Login'}
        </button>
      </form>

      {/* Screen reader announcement */}
      {isLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          {mode === 'change' ? 'Changing' : 'Resetting'} your password, please wait
        </div>
      )}
    </AuthLayout>
  );
};

export default ResetPassword;
