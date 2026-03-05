/**
 * Register Page (Refactored)
 * 
 * Location: src/features/auth/pages/Register.tsx
 * 
 * ✅ IMPROVEMENTS:
 * - Uses shared AuthLayout component
 * - Uses shared validation utilities
 * - Password strength indicator
 * - Full accessibility (WCAG 2.1 AA)
 * - Caps Lock warning
 * - Auto-focus email field
 * - User-friendly error messages
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { authService } from '../../services/authService';
import { validateEmail, validatePasswordMatch, checkPasswordStrength, validateClientId, VALIDATION_LIMITS } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { PasswordStrengthIndicator } from '../../components/auth/PasswordStrengthIndicator';
import { useCapsLock } from '../../components/auth/CapsLockWarning';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

const Register: React.FC = () => {
  // Form state
  const [email, setEmail] = useState('');
  const [clientId, setClientId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [clientIdError, setClientIdError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmPasswordError, setConfirmPasswordError] = useState('');
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [isConfirmPasswordFocused, setIsConfirmPasswordFocused] = useState(false);

  // Refs
  const emailInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const isCapsLockOn = useCapsLock();
  const { toasts, showError, removeToast } = useToast();

  // Auto-focus email on mount
  useEffect(() => {
    emailInputRef.current?.focus();
  }, []);

  /**
   * Handle email change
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
   * Handle client ID change
   */
  const handleClientIdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setClientId(e.target.value);
    if (clientIdError) setClientIdError('');
  };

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
   * Handle form submission
   */
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    // Reset errors
    let valid = true;
    setEmailError('');
    setClientIdError('');
    setPasswordError('');
    setConfirmPasswordError('');

    // Email validation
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

    // Client ID validation
    const clientIdResult = validateClientId(clientId);
    if (!clientIdResult.valid) {
      setClientIdError(clientIdResult.error || '');
      valid = false;
    }

    // Password validation with strength check
    if (!password.trim()) {
      setPasswordError('Password is required');
      valid = false;
    } else {
      const strength = checkPasswordStrength(password);
      if (!strength.isStrong) {
        setPasswordError(`Password needs: ${strength.unmetRequirements[0]}`);
        valid = false;
      }
    }

    // Confirm password validation
    const matchResult = validatePasswordMatch(password, confirmPassword);
    if (!matchResult.valid) {
      setConfirmPasswordError(matchResult.error || '');
      valid = false;
    }

    if (!valid) return;

    // API request
    setIsLoading(true);
    try {
      const result = await authService.register({
        email: email.trim(),
        client_id: clientId.trim(),
        password: password.trim(),
      });

      if (result.success) {
        // Navigate with success state
        navigate('/', { 
          replace: true, 
          state: { 
            message: result.message || 'Account created successfully! Please log in.',
            type: 'success'
          } 
        });
      } else {
        showError(result.error || 'Unable to create account. Please try again.');
      }
    } catch (err) {
      showError('Unable to connect. Please check your internet connection.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create Account"
      subtitle="Enter your details to register for RxApps360"
      compact={true}
      variant="register"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Registration Form */}
      <form 
        onSubmit={handleRegister} 
        className={styles.formContainer} 
        noValidate
        aria-label="Registration form"
      >
        {/* Email Input */}
        <div className={`${styles.inputGroup} ${styles.registerInputGroup}`}>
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

        {/* Client ID Input */}
        <div className={`${styles.inputGroup} ${styles.registerInputGroup}`}>
          <label htmlFor="clientId" className={styles.inputLabel}>
            Client ID
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="clientId"
              type="text"
              placeholder="Enter your organization's client ID"
              value={clientId}
              onChange={handleClientIdChange}
              className={`${styles.styledInput} ${clientIdError ? styles.error : ''}`}
              disabled={isLoading}
              aria-invalid={!!clientIdError}
              aria-describedby={clientIdError ? 'clientId-error' : undefined}
              aria-required="true"
              autoComplete="organization"
              maxLength={VALIDATION_LIMITS.CLIENT_ID_MAX}
            />
          </div>
          {clientIdError && (
            <p id="clientId-error" className={styles.errorMessage} role="alert">
              {clientIdError}
            </p>
          )}
        </div>

        {/* Password Input */}
        <div className={`${styles.inputGroup} ${styles.registerInputGroup}`}>
          <label htmlFor="password" className={styles.inputLabel}>
            Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Create a password"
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
          {/* Error message - absolute in gap */}
          {passwordError && (
            <p className={styles.errorMessage} role="alert">
              {passwordError}
            </p>
          )}
          {/* Password Strength - inline, pushes content down */}
          {password && isPasswordFocused && (
            <div id="password-requirements" className={styles.strengthIndicator}>
              <PasswordStrengthIndicator password={password} />
            </div>
          )}
          {/* Caps Lock Warning - inline, pushes content down */}
          {isCapsLockOn && isPasswordFocused && (
            <div className={styles.capsLockWarning}>
              ⚠️ Caps Lock is on
            </div>
          )}
        </div>

        {/* Confirm Password Input */}
        <div className={`${styles.inputGroup} ${styles.registerInputGroup}`}>
          <label htmlFor="confirmPassword" className={styles.inputLabel}>
            Confirm Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Confirm your password"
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
          {/* Error message - absolute in gap */}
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
          {isCapsLockOn && isConfirmPasswordFocused && (
            <div className={styles.capsLockWarning}>
              ⚠️ Caps Lock is on
            </div>
          )}
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className={`${styles.primaryButton} ${styles.registerButton}`}
          disabled={isLoading}
          aria-busy={isLoading}
        >
          {isLoading ? (
            <div className={styles.loadingContent}>
              <div className={styles.spinner} aria-hidden="true" />
              <span>Creating account...</span>
            </div>
          ) : (
            'Register'
          )}
        </button>

        {/* Login Link */}
        <p className={styles.footerLink}>
          Already have an account?{' '}
          <Link to="/login">Login here</Link>
        </p>
      </form>

      {/* Screen reader announcement */}
      {isLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          Creating your account, please wait
        </div>
      )}
    </AuthLayout>
  );
};

export default Register;