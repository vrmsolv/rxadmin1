/**
 * MFA Verification Page (Refactored)
 * 
 * Location: src/features/auth/pages/MFA.tsx
 * 
 * ✅ IMPROVEMENTS:
 * - Uses shared AuthLayout component
 * - Uses shared validation utilities
 * - Uses shared Toast component (removed inline toast)
 * - Session timeout warning (visual alert when < 60s)
 * - Full accessibility (WCAG 2.1 AA)
 * - Auto-focus OTP field
 * - User-friendly error messages
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { mfaService } from '../../services/mfaService';
import { useAuth } from '../../contexts/AuthContext';
import { validateOtp, VALIDATION_LIMITS } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

const MFA: React.FC = () => {
  // Form state
  const [otp, setOtp] = useState('');
  
  // UI state
  const [isVerifyLoading, setIsVerifyLoading] = useState(false);
  const [isEmailLoading, setIsEmailLoading] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [countdown, setCountdown] = useState(300); // 5 minutes
  const [otpCooldown, setOtpCooldown] = useState(0);

  // Refs
  const otpInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const { setAuthenticated, logout } = useAuth();
  const { toasts, showSuccess, showError, showWarning, removeToast } = useToast();

  // Auto-focus OTP field on mount
  useEffect(() => {
    otpInputRef.current?.focus();
  }, []);

  // Countdown timer
  useEffect(() => {
    if (countdown <= 0) {
      showError('Session expired. Please login again.');
      setTimeout(() => {
        logout();
        navigate('/login', { replace: true });
      }, 1500);
      return;
    }

    // Show warning at 60 seconds
    if (countdown === 60) {
      showWarning('Session expires in 1 minute!');
    }

    const timer = setTimeout(() => {
      setCountdown(prev => prev - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [countdown, navigate, logout, showError, showWarning]);

  // OTP cooldown timer
  useEffect(() => {
    if (otpCooldown === 0) return;
    const timer = setInterval(() => setOtpCooldown(prev => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  /**
   * Handle OTP input change
   */
  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const onlyNums = e.target.value.replace(/\D/g, '').slice(0, VALIDATION_LIMITS.OTP_MAX);
    setOtp(onlyNums);
    if (otpError) setOtpError('');
  };

  /**
   * Handle verify submission
   */
  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validate OTP
    const otpResult = validateOtp(otp);
    if (!otpResult.valid) {
      setOtpError(otpResult.error || '');
      return;
    }

    setIsVerifyLoading(true);
    try {
      const result = await mfaService.verifyMfa(otp.trim());

      if (result.success) {
        setAuthenticated(result.expiresAt);
        showSuccess('Authentication successful!');
        setTimeout(() => navigate('/modules', { replace: true }), 1000);
      } else {
        if (result.error?.toLowerCase().includes('expired')) {
          showError('Session expired. Please login again.');
          setTimeout(() => {
            logout();
            navigate('/login', { replace: true });
          }, 1500);
        } else {
          setOtpError(result.error || 'Invalid code. Please try again.');
        }
      }
    } catch (err) {
      setOtpError('Verification failed. Please try again.');
    } finally {
      setIsVerifyLoading(false);
    }
  };

  /**
   * Handle email OTP request
   */
  const handleEmailCode = async () => {
    if (isEmailLoading || otpCooldown > 0) return;

    setIsEmailLoading(true);

    try {
      const result = await mfaService.requestEmailOtp();
      
      if (result.success) {
        showSuccess(result.message || 'Code sent to your email');
        setOtpCooldown(60);  // Match backend throttle (60s)
      } else {
        showError(result.error || 'Failed to send code. Please try again.');
      }
    } catch (err) {
      showError('Unable to send code. Please try again.');
    } finally {
      setIsEmailLoading(false);
    }
  };

  /**
   * Handle back to login
   */
  const handleBackToLogin = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // Determine if session is critical (< 60 seconds)
  const isSessionCritical = countdown <= 60;
  
  // Show validation hint while typing (not enough digits yet)
  const showLengthHint = otp.length > 0 && otp.length < VALIDATION_LIMITS.OTP_MIN && !otpError;

  return (
    <AuthLayout
      title="Multi-Factor Authentication"
      subtitle="Enter the 6-digit code from your Authenticator app or click below to receive it via email"
      countdown={countdown}
      compact={true}
      variant="mfa"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Session Timeout Warning */}
      {isSessionCritical && (
        <div 
          className={`${styles.timeoutWarning} ${countdown <= 30 ? styles.critical : ''}`}
          role="alert"
          aria-live="assertive"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12,6 12,12 16,14" />
          </svg>
          <span>
            {countdown <= 30 
              ? `Session expires in ${countdown} seconds!` 
              : `Session expires in ${countdown} seconds`
            }
          </span>
        </div>
      )}

      {/* MFA Form */}
      <form 
        onSubmit={handleVerify} 
        className={styles.formContainer}
        noValidate
        aria-label="MFA verification form"
      >
        {/* OTP Input */}
        <div className={`${styles.inputGroup} ${styles.mfaInputGroup}`}>
          <label htmlFor="otp" className={styles.inputLabel}>
            Authentication Code
          </label>
          <div className={styles.inputWrapper}>
            <input
              ref={otpInputRef}
              id="otp"
              type="text"
              inputMode="numeric"
              maxLength={VALIDATION_LIMITS.OTP_MAX}
              placeholder={`Enter ${VALIDATION_LIMITS.OTP_MIN}-digit code`}
              value={otp}
              onChange={handleOtpChange}
              className={`${styles.styledInput} ${styles.otpInput} ${otpError ? styles.error : ''}`}
              disabled={isVerifyLoading}
              aria-invalid={!!otpError}
              aria-describedby={otpError ? 'otp-error' : showLengthHint ? 'otp-hint' : undefined}
              aria-required="true"
              autoComplete="one-time-code"
            />
          </div>
          {/* Error message - absolute positioned */}
          {otpError && (
            <p id="otp-error" className={styles.errorMessage} role="alert">
              {otpError}
            </p>
          )}
          {/* Length hint while typing */}
          {showLengthHint && (
            <p id="otp-hint" className={styles.errorMessage}>
              Code must be {VALIDATION_LIMITS.OTP_MIN} digits
            </p>
          )}
        </div>

        {/* Verify Button */}
        <button
          type="submit"
          className={`${styles.primaryButton} ${styles.mfaButton}`}
          disabled={isVerifyLoading || otp.length < VALIDATION_LIMITS.OTP_MIN}
          aria-busy={isVerifyLoading}
        >
          {isVerifyLoading ? (
            <div className={styles.loadingContent}>
              <div className={styles.spinner} aria-hidden="true" />
              <span>Verifying...</span>
            </div>
          ) : (
            'Verify'
          )}
        </button>

        {/* Email Code Button */}
        <button
          type="button"
          className={`${styles.primaryButton} ${styles.mfaButton}`}
          onClick={handleEmailCode}
          disabled={isEmailLoading || otpCooldown > 0}
        >
          {otpCooldown > 0 
            ? `Retry in ${otpCooldown}s` 
            : 'Email the Code'
          }
        </button>

        {/* Back to Login Button */}
        <button
          type="button"
          className={`${styles.primaryButton} ${styles.mfaButton}`}
          onClick={handleBackToLogin}
          disabled={isVerifyLoading || isEmailLoading}
        >
          Back to Login
        </button>
      </form>

      {/* Screen reader announcement */}
      {isVerifyLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          Verifying your code, please wait
        </div>
      )}
    </AuthLayout>
  );
};

export default MFA;