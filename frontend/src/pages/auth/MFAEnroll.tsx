/**
 * MFA Enrollment Page (Refactored)
 * 
 * Location: src/features/auth/pages/MFAEnroll.tsx
 * 
 * ✅ IMPROVEMENTS:
 * - Uses shared AuthLayout component
 * - Uses shared validation utilities
 * - Uses shared Toast component
 * - Progress indicator (Step 1 of 2)
 * - Session timeout warning
 * - Full accessibility (WCAG 2.1 AA)
 * - Auto-focus OTP field on verify step
 * - User-friendly error messages
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { mfaService } from '../../services/mfaService';
import { useAuth } from '../../contexts/AuthContext';
import { validateOtp, VALIDATION_LIMITS } from '../../utils/validation';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { MfaEnrollSkeleton } from '../../components/common/LoadingSkeleton';
import { useToast, ToastContainer } from '../../components/common/Toast';
import styles from '../../components/auth/AuthLayout.module.css';

type EnrollStep = 'scan' | 'verify';

const MfaEnroll: React.FC = () => {
  // Form state
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<EnrollStep>('scan');
  
  // Data state
  const [qrData, setQrData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  
  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess] = useState(false); // TODO: Implement success state after enrollment
  const [otpError, setOtpError] = useState('');
  const [fetchError, setFetchError] = useState('');
  const [countdown, setCountdown] = useState(300); // 5 minutes
  const [copied, setCopied] = useState(false);

  // Refs
  const otpInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const navigate = useNavigate();
  const { setAuthenticated, logout } = useAuth();
  const { toasts, showSuccess, showError, showWarning, removeToast } = useToast();

  // Fetch enrollment data on mount
  useEffect(() => {
    // Skip if enrollment just completed (persists across remount)
    if (sessionStorage.getItem('mfa_enroll_success') === 'true') {
      sessionStorage.removeItem('mfa_enroll_success');
      return;
    }
    
    const fetchEnrollData = async () => {
      try {
        const result = await mfaService.enrollMfa();

        if (result.success && result.secret && result.otpauthUrl) {
          setQrData({
            secret: result.secret,
            otpauthUrl: result.otpauthUrl,
          });
        } else {
          setFetchError(result.error || 'Unable to load enrollment data. Please try again.');
        }
      } catch (err) {
        setFetchError('Unable to connect. Please check your internet connection.');
      }
    };

    fetchEnrollData();
  }, []);

  // Auto-focus OTP field when moving to verify step
  useEffect(() => {
    if (step === 'verify') {
      setTimeout(() => otpInputRef.current?.focus(), 100);
    }
  }, [step]);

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

  /**
   * Handle OTP input change
   */
  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const onlyNums = e.target.value.replace(/\D/g, '').slice(0, VALIDATION_LIMITS.OTP_MAX);
    setOtp(onlyNums);
    if (otpError) setOtpError('');
  };

  /**
   * Copy secret to clipboard
   */
  const copySecret = async () => {
    if (qrData?.secret) {
      try {
        await navigator.clipboard.writeText(qrData.secret);
        setCopied(true);
        showSuccess('Setup key copied to clipboard');
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        showError('Failed to copy. Please select and copy manually.');
      }
    }
  };

  /**
   * Handle back to login
   */
  const handleBackToLogin = () => {
    logout();
    navigate('/login', { replace: true });
  };

  /**
   * Handle verify enrollment
   */
  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate OTP
    const otpResult = validateOtp(otp);
    if (!otpResult.valid) {
      setOtpError(otpResult.error || '');
      return;
    }

    setIsLoading(true);
    try {
      const result = await mfaService.verifyMfaEnrollment(otp.trim());

      if (result.success) {
        sessionStorage.setItem('mfa_enroll_success', 'true'); // Persist across remount
        setAuthenticated(result.expiresAt);
        showSuccess('MFA enrollment complete!');
        navigate('/modules', { replace: true });
      } else {
        setOtpError(result.error || 'Invalid code. Please try again.');
      }
    } catch (err) {
      setOtpError('Verification failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Determine if session is critical (< 60 seconds)
  const isSessionCritical = countdown <= 60;

  // Show validation hint while typing (not enough digits yet)
  const showLengthHint = otp.length > 0 && otp.length < VALIDATION_LIMITS.OTP_MIN && !otpError;

  // Get step title and subtitle
  const getStepContent = () => {
    if (step === 'scan') {
      return {
        title: 'Set Up MFA',
        subtitle: 'Scan the QR code with your authenticator app (Google Authenticator, Authy, etc.)',
      };
    }
    return {
      title: 'Verify Setup',
      subtitle: 'Enter the 6-digit code from your authenticator app to complete setup',
    };
  };

  const { title, subtitle } = getStepContent();

  return (
    <AuthLayout
      title={title}
      subtitle={subtitle}
      countdown={countdown}
      compact={true}
      variant="mfaEnroll"
    >
      {/* Toast Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Progress Indicator */}
      <div 
        className={styles.progressIndicator}
        role="progressbar"
        aria-valuenow={step === 'scan' ? 1 : 2}
        aria-valuemin={1}
        aria-valuemax={2}
        aria-label={`Step ${step === 'scan' ? 1 : 2} of 2`}
      >
        <span className={`${styles.progressStep} ${styles.progressStepActive}`}>
          {step === 'verify' ? '✓' : '1'}
        </span>
        <span className={styles.progressLabel}>Scan QR</span>
        <span className={`${styles.progressLine} ${step === 'verify' ? styles.progressLineActive : styles.progressLineInactive}`} />
        <span className={`${styles.progressStep} ${step === 'verify' ? styles.progressStepActive : styles.progressStepInactive}`}>
          2
        </span>
        <span className={step === 'verify' ? styles.progressLabel : styles.progressLabelInactive}>Verify</span>
      </div>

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
          <span>Session expires in {countdown} seconds</span>
        </div>
      )}

      {/* Step 1: QR Code */}
      {step === 'scan' && (
        <div className={styles.formContainer}>
          {/* Success State - show while navigating */}
          {isSuccess ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <div className={styles.successIcon}>✓</div>
              <p style={{ color: '#10b981', fontSize: '18px', fontWeight: '600' }}>
                MFA enrollment complete!
              </p>
              <p style={{ color: '#666', marginTop: '8px' }}>
                Redirecting...
              </p>
            </div>
          ) : fetchError ? (
            <div style={{ textAlign: 'center' }}>
              <p style={{ color: '#ef4444', marginBottom: '20px' }} role="alert">
                {fetchError}
              </p>
              <button
                className={`${styles.primaryButton} ${styles.mfaEnrollButton}`}
                onClick={() => window.location.reload()}
              >
                Try Again
              </button>
              <button
                className={`${styles.primaryButton} ${styles.mfaEnrollButton}`}
                onClick={handleBackToLogin}
              >
                Back to Login
              </button>
            </div>
          ) : qrData ? (
            <>
              {/* QR Code */}
              <div className={styles.qrCodeContainer}>
                <div className={styles.qrCodeBox}>
                  <QRCodeSVG
                    value={qrData.otpauthUrl}
                    size={140}
                    level="M"
                    aria-label="QR code for authenticator app"
                  />
                </div>
              </div>

              {/* Setup Key */}
              <div className={styles.setupKeyContainer}>
                <p className={styles.setupKeyLabel}>
                  Or enter this setup key manually:
                </p>
                <div className={styles.setupKeyBox}>
                  <code className={styles.setupKeyCode} aria-label="Setup key">
                    {qrData.secret}
                  </code>
                  <button
                    type="button"
                    onClick={copySecret}
                    className={`${styles.copyButton} ${copied ? styles.copyButtonSuccess : ''}`}
                    aria-label="Copy setup key to clipboard"
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Backup Reminder Checkbox */}
              <label className={styles.backupCheckbox}>
                <input
                  type="checkbox"
                  checked={hasBackup}
                  onChange={(e) => setHasBackup(e.target.checked)}
                  aria-describedby="backup-warning"
                />
                <span>I have saved my setup key in a secure location</span>
              </label>
              <p id="backup-warning" className={styles.backupWarning}>
                ⚠️ Save this key! You'll need it to recover access if you lose your device.
              </p>

              {/* Continue Button */}
              <button
                type="button"
                className={`${styles.primaryButton} ${styles.mfaEnrollButton}`}
                onClick={() => setStep('verify')}
                disabled={!hasBackup}
              >
                Continue
              </button>
            </>
          ) : (
            <MfaEnrollSkeleton />
          )}
        </div>
      )}

      {/* Step 2: Verify Code */}
      {step === 'verify' && (
        <div className={styles.formContainer}>
          {/* Success State - show while navigating */}
          {isSuccess ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <div className={styles.successIcon}>✓</div>
              <p style={{ color: '#10b981', fontSize: '18px', fontWeight: '600' }}>
                MFA enrollment complete!
              </p>
              <p style={{ color: '#666', marginTop: '8px' }}>
                Redirecting...
              </p>
            </div>
          ) : (
            <form 
              onSubmit={handleVerifyEnroll} 
              noValidate
              aria-label="Verify MFA enrollment form"
            >
              {/* OTP Input */}
              <div className={`${styles.inputGroup} ${styles.mfaInputGroup}`}>
                <label htmlFor="otp" className={styles.inputLabel}>
                  Authenticator Code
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
                    disabled={isLoading}
                    aria-invalid={!!otpError}
                    aria-describedby={otpError ? 'otp-error' : showLengthHint ? 'otp-hint' : undefined}
                    aria-required="true"
                    autoComplete="one-time-code"
                  />
                </div>
                {/* Error message */}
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
                className={`${styles.primaryButton} ${styles.mfaEnrollButton}`}
                disabled={isLoading || otp.length < VALIDATION_LIMITS.OTP_MIN}
                aria-busy={isLoading}
              >
                {isLoading ? (
                  <div className={styles.loadingContent}>
                    <div className={styles.spinner} aria-hidden="true" />
                    <span>Verifying...</span>
                  </div>
                ) : (
                  'Verify & Complete'
                )}
              </button>

              {/* Back Button */}
              <button
                type="button"
                className={`${styles.primaryButton} ${styles.mfaEnrollButton}`}
                onClick={() => setStep('scan')}
                disabled={isLoading}
              >
                Back
              </button>
            </form>
          )}
        </div>
      )}

      {/* Screen reader announcement */}
      {isLoading && (
        <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
          {step === 'scan' ? 'Loading enrollment data' : 'Verifying your code, please wait'}
        </div>
      )}
    </AuthLayout>
  );
};

export default MfaEnroll;