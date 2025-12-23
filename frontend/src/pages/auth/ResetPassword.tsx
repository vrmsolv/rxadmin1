/**
 * Reset Password Page (Refactored)
 * 
 * Location: src/features/auth/pages/ResetPassword.tsx
 * 
 * ✅ IMPROVEMENTS:
 * - Uses shared AuthLayout component
 * - Uses shared validation utilities
 * - Uses shared PasswordStrengthIndicator
 * - Uses shared Toast component
 * - Full accessibility (WCAG 2.1 AA)
 * - Caps Lock warning
 * - Auto-focus password field
 * - User-friendly error messages
 * - Removed deprecated onKeyPress
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { authService } from '../../services/authService';
import { validatePasswordMatch, checkPasswordStrength } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { PasswordStrengthIndicator } from '../../components/auth/PasswordStrengthIndicator';
import { CapsLockWarning, useCapsLock } from '../../components/auth/CapsLockWarning';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

const ResetPassword: React.FC = () => {
  // Form state
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [tokenError, setTokenError] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [isConfirmPasswordFocused, setIsConfirmPasswordFocused] = useState(false);

  // Refs
  const passwordInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const isCapsLockOn = useCapsLock();
  const { toasts, showSuccess, showError, removeToast } = useToast();

  // Extract token from URL and auto-focus
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('token');

    if (!tokenParam) {
      setTokenError('Invalid or missing reset link. Please request a new password reset.');
    } else {
      setToken(tokenParam);
      // Auto-focus password field after token is set
      setTimeout(() => passwordInputRef.current?.focus(), 100);
    }
  }, []);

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
   * Handle back to login
   */
  const handleBackToLogin = () => {
    navigate('/login', { replace: true });
  };

  /**
   * Handle form submission
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Reset errors
    setPasswordError('');
    setConfirmPasswordError('');

    // Validate password strength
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

    if (!token) {
      setTokenError('Invalid reset token. Please request a new password reset link.');
      return;
    }

    // API call
    setIsLoading(true);
    try {
      const result = await authService.resetPassword(token, password);

      if (result.success) {
        setIsSuccess(true);
        showSuccess('Password updated successfully!');
        setTimeout(() => navigate('/login', { replace: true }), 2500);
      } else {
        // Handle specific errors
        if (result.error?.toLowerCase().includes('expired')) {
          showError('This reset link has expired. Please request a new one.');
        } else if (result.error?.toLowerCase().includes('used')) {
          showError('This reset link has already been used. Please request a new one.');
        } else {
          showError(result.error || 'Unable to reset password. Please try again.');
        }
      }
    } catch (err) {
      console.error('Reset password error:', err);
      showError('Unable to connect. Please check your internet connection.');
    } finally {
      setIsLoading(false);
    }
  };

  // Success state
  if (isSuccess) {
    return (
      <AuthLayout
        title="Password Updated"
        subtitle="Your password has been reset successfully"
        compact={true}
        variant="resetPassword"
      >
        <ToastContainer toasts={toasts} onRemove={removeToast} />
        
        <div style={{ textAlign: 'center' }}>
          <div className={styles.successIcon} aria-hidden="true">
            ✓
          </div>
          
          <p style={{ color: '#666', marginBottom: '24px' }}>
            You can now use your new password to log in.
          </p>
          
          <p style={{ color: '#999', fontSize: '14px', marginBottom: '32px' }}>
            Redirecting to login...
          </p>
          
          <button
            onClick={handleBackToLogin}
            className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          >
            Go to Login
          </button>
        </div>
      </AuthLayout>
    );
  }

  // Token error state
  if (tokenError) {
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
            ⚠️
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
            onClick={handleBackToLogin}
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
      title="Reset Password"
      subtitle="Enter your new password below"
      compact={true}
      variant="resetPassword"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Reset Password Form */}
      <form 
        onSubmit={handleSubmit} 
        className={styles.formContainer}
        noValidate
        aria-label="Reset password form"
      >
        {/* Info Note */}
        <p className={styles.infoNote}>
          This link is valid for 30 minutes and can only be used once.
        </p>

        {/* New Password Input */}
        <div className={`${styles.inputGroup} ${styles.resetPasswordInputGroup}`}>
          <label htmlFor="password" className={styles.inputLabel}>
            New Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              ref={passwordInputRef}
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
          {/* Error message - absolute positioned */}
          {passwordError && (
            <p className={styles.errorMessage} role="alert">
              {passwordError}
            </p>
          )}
          
          {/* Password Strength Indicator - inline */}
          {password && isPasswordFocused && (
            <div id="password-requirements" className={styles.strengthIndicator}>
              <PasswordStrengthIndicator password={password} />
            </div>
          )}
          
          {/* Caps Lock Warning - inline */}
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
          {/* Error message - absolute positioned */}
          {confirmPasswordError && (
            <p id="confirmPassword-error" className={styles.errorMessage} role="alert">
              {confirmPasswordError}
            </p>
          )}
          {/* Password Strength - inline */}
          {confirmPassword && isConfirmPasswordFocused && (
            <div className={styles.strengthIndicator}>
              <PasswordStrengthIndicator password={confirmPassword} />
            </div>
          )}
          
          {/* Caps Lock Warning - inline */}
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
              <span>Resetting...</span>
            </div>
          ) : (
            'Reset Password'
          )}
        </button>

        {/* Back to Login Button */}
        <button
          type="button"
          className={`${styles.primaryButton} ${styles.resetPasswordButton}`}
          onClick={handleBackToLogin}
          disabled={isLoading}
        >
          Back to Login
        </button>
      </form>

      {/* Screen reader announcement */}
      {isLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          Resetting your password, please wait
        </div>
      )}
    </AuthLayout>
  );
};

export default ResetPassword;