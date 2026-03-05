/**
 * Forgot Password Page (Refactored)
 * 
 * Location: src/features/auth/pages/ForgotPassword.tsx
 * 
 * ✅ IMPROVEMENTS:
 * - Removed dead code (password reset form - handled by ResetPassword.tsx)
 * - Uses shared AuthLayout component
 * - Uses shared validation utilities
 * - Uses shared Toast component
 * - Full accessibility (WCAG 2.1 AA)
 * - Auto-focus email field
 * - User-friendly error messages
 * 
 * NOTE: This page ONLY handles "enter email, send reset link".
 * Password reset is handled by ResetPassword.tsx (linked from email).
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { authService } from '../../services/authService';
import { validateEmail, VALIDATION_LIMITS } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

const ForgotPassword: React.FC = () => {
  // Form state
  const [email, setEmail] = useState('');
  
  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);

  // Refs
  const emailInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const { toasts, showSuccess, showError, removeToast } = useToast();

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
   * Handle back to login
   */
  const handleBackToLogin = () => {
    navigate('/login', { replace: true });
  };

  /**
   * Handle send reset link
   */
  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validate email
    setEmailError('');
    
    if (!email.trim()) {
      setEmailError('Email is required');
      return;
    }

    const emailResult = validateEmail(email);
    if (!emailResult.valid) {
      setEmailError(emailResult.error || '');
      return;
    }

    // API call
    setIsLoading(true);
    
    try {
      const result = await authService.requestPasswordReset(email.trim());

      if (result.success) {
        setIsSubmitted(true);
        showSuccess(result.message || 'Password reset link sent to your email');
        
        // Redirect back to login after delay
        setTimeout(() => {
          navigate('/login', { replace: true });
        }, 3000);
      } else {
        // Handle specific error cases
        if (result.emailFound === false) {
          setEmailError('No account found with this email address');
        } else if (result.retryAfterSeconds !== undefined) {
          // Rate limited - show precise wait time
          const minutes = Math.ceil(result.retryAfterSeconds / 60);
          showError(`Too many requests. Please try again in ${minutes} minute${minutes !== 1 ? 's' : ''}.`);
        } else if (result.error?.toLowerCase().includes('too many')) {
          // Fallback for rate limit without retry time
          showError(result.error);
        } else {
          showError(result.error || 'Unable to send reset link. Please try again.');
        }
      }
    } catch (err) {
      showError('Unable to connect. Please check your internet connection.');
    } finally {
      setIsLoading(false);
    }
  };

  // Success state - show confirmation
  if (isSubmitted) {
    return (
      <AuthLayout
        title="Check Your Email"
        subtitle="We've sent a password reset link to your email address"
        compact={true}
        variant="forgotPassword"
      >
        <ToastContainer toasts={toasts} onRemove={removeToast} />
        
        <div style={{ textAlign: 'center' }}>
          <div 
            style={{ 
              fontSize: '64px', 
              marginBottom: '20px',
              animation: 'fadeIn 0.5s ease'
            }}
            aria-hidden="true"
          >
            ✉️
          </div>
          
          <p style={{ color: '#666', marginBottom: '24px', lineHeight: '1.6' }}>
            If an account exists for <strong>{email}</strong>, you'll receive 
            an email with instructions to reset your password.
          </p>
          
          <p style={{ color: '#999', fontSize: '14px', marginBottom: '32px' }}>
            Didn't receive the email? Check your spam folder or try again.
          </p>
          
          <button
            onClick={handleBackToLogin}
            className={`${styles.primaryButton} ${styles.forgotPasswordButton}`}
          >
            Back to Login
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Forgot Password"
      subtitle="Enter your registered email to receive a reset link"
      compact={true}
      variant="forgotPassword"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Forgot Password Form */}
      <form 
        onSubmit={handleSendResetLink} 
        className={styles.formContainer}
        noValidate
        aria-label="Forgot password form"
      >
        {/* Email Input */}
        <div className={`${styles.inputGroup} ${styles.forgotPasswordInputGroup}`}>
          <label htmlFor="email" className={styles.inputLabel}>
            Email
          </label>
          <div className={styles.inputWrapper}>
            <input
              ref={emailInputRef}
              id="email"
              type="email"
              placeholder="Enter your registered email"
              value={email}
              onChange={handleEmailChange}
              onBlur={handleEmailBlur}
              className={`${styles.styledInput} ${emailError ? styles.error : ''}`}
              disabled={isLoading}
              aria-invalid={!!emailError}
              aria-describedby={emailError ? 'email-error' : 'email-hint'}
              aria-required="true"
              autoComplete="email"
              maxLength={VALIDATION_LIMITS.EMAIL_MAX}
            />
          </div>
          {/* Error message - absolute positioned */}
          {emailError && (
            <p id="email-error" className={styles.errorMessage} role="alert">
              {emailError}
            </p>
          )}
          <p id="email-hint" className={styles.srOnly}>
            Enter the email address associated with your account
          </p>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className={`${styles.primaryButton} ${styles.forgotPasswordButton}`}
          disabled={isLoading}
          aria-busy={isLoading}
        >
          {isLoading ? (
            <div className={styles.loadingContent}>
              <div className={styles.spinner} aria-hidden="true" />
              <span>Sending...</span>
            </div>
          ) : (
            'Send Reset Link'
          )}
        </button>

        {/* Back to Login Button */}
        <button
          type="button"
          className={`${styles.primaryButton} ${styles.forgotPasswordButton}`}
          onClick={handleBackToLogin}
          disabled={isLoading}
        >
          Back to Login
        </button>

        {/* Login Link */}
        <p className={styles.footerLink}>
          Remember your password?{' '}
          <Link to="/login">Login here</Link>
        </p>
      </form>

      {/* Screen reader announcement */}
      {isLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          Sending password reset link, please wait
        </div>
      )}
    </AuthLayout>
  );
};

export default ForgotPassword;