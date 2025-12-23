/**
 * MFA Enrollment Page
 * 
 * Location: src/features/auth/pages/MFAEnroll.tsx
 * 
 * ✅ UPDATES:
 * - Uses transformed mfaService results (MfaEnrollResult, MfaEnrollVerifyResult)
 * - Cleaner result handling with typed responses
 * - Uses normalized otpauthUrl field (camelCase)
 * 
 * ✅ CRITICAL FIX: Uses local QR generation instead of third-party API
 * ✅ Added backup codes reminder
 * ✅ Better state management
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { mfaService } from '../services/mfaService';
import { useAuth } from '../context/AuthContext';
import styles from './MFAEnroll.module.css';

type EnrollStep = 'info' | 'verify';

const MfaEnroll: React.FC = () => {
  // Form state
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<EnrollStep>('info');
  
  // Data state
  const [qrData, setQrData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  
  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [countdown, setCountdown] = useState(300); // 5 minutes

  const navigate = useNavigate();
  const { setToken } = useAuth();

  /**
   * ✅ UPDATED: Uses transformed MfaEnrollResult
   */
  useEffect(() => {
    const fetchEnrollData = async () => {
      try {
        const result = await mfaService.enrollMfa();

        if (result.success && result.secret && result.otpauthUrl) {
          setQrData({
            secret: result.secret,
            otpauthUrl: result.otpauthUrl, // Using normalized camelCase field
          });
        } else {
          setVerifyError(result.error || 'Failed to fetch enrollment data');
        }
      } catch (err) {
        console.error('MFA Enroll fetch error:', err);
        setVerifyError('Error loading enrollment. Please try again.');
      }
    };

    fetchEnrollData();
  }, []);

/**
 * Countdown timer - redirect to login after 5 minutes
 */
useEffect(() => {
  if (countdown <= 0) {
    setVerifyError("Session expired. Please login again.");
    setTimeout(() => navigate('/login', { replace: true }), 1500);
    return;
  }

  const timer = setTimeout(() => {
    setCountdown((prev) => prev - 1);
  }, 1000);

  return () => clearTimeout(timer);
}, [countdown, navigate]);

  /**
   * Handle OTP input change
   */
  const handleOtpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const onlyNums = e.target.value.replace(/\D/g, '').slice(0, 6);
    setOtp(onlyNums);

    // Real-time validation
    if (onlyNums.length > 0 && onlyNums.length < 6) {
      setOtpError('Code must be 6 digits');
    } else {
      setOtpError('');
    }
    setVerifyError('');
  };

  /**
   * ✅ UPDATED: Uses transformed MfaEnrollVerifyResult
   */
  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validation
    setOtpError('');
    setVerifyError('');

    if (!otp.trim()) {
      setOtpError('Please enter the code from your authenticator');
      return;
    }

    if (otp.length < 6) {
      setOtpError('Code must be 6 digits');
      return;
    }

    // API call
    setIsLoading(true);
    try {
      const result = await mfaService.verifyMfaEnrollment(otp.trim());

      if (result.success && result.token) {
        setToken(result.token);
        setVerifyError('');
        navigate('/modules', { replace: true });
      } else {
        setVerifyError(result.error || 'Invalid authentication code. Please try again.');
      }
    } catch (err) {
      console.error('MFA Enroll verify error:', err);
      setVerifyError('Verification failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Copy secret to clipboard
   */
  const copySecret = () => {
    if (qrData?.secret) {
      navigator.clipboard.writeText(qrData.secret);
      // Could add toast notification here
    }
  };

  return (
    <div className={styles.loginContent}>
      {/* Background layers */}
      <div className={styles.loginBackground} />
      <div className={styles.flowingWaves} />

      <div className={styles.loginGrid}>
        <div className={styles.loginRow}>
          {/* Left Panel - Logo */}
          <div className={styles.leftPanel}>
            <div className={styles.hospitalLogo}>
              <img
                src="/images/md-and.svg.png"
                alt="Hospital Logo"
                className={styles.logoImage}
              />
            </div>
          </div>

          {/* Right Panel - MFA Enrollment */}
          <div className={styles.rightPanel}>
            {/* Branding */}
            <div className={styles.brandSection}>
              <div className={styles.massLogo}>
                <img
                  src="/images/mass-logo.png"
                  alt="MASS Technologies"
                  className={styles.logoImage}
                />
              </div>
              <span className={styles.brandText}>RxAsset</span>
            </div>

            {/* Welcome Section */}
            <div className={styles.welcomeSection}>
              <h1 className={styles.welcomeTitle}>Enroll in MFA</h1>
              <p className={styles.welcomeSubtitle}>
                Secure your account by setting up Multi-Factor Authentication.
              </p>
  	      <p className={styles.countdown}>
    		You'll be redirected to login in <strong>{countdown}s</strong>.
  	      </p>
            </div>

            {/* Step 1: QR Code */}
            {step === 'info' && (
              <>
                {qrData ? (
                  <>
                    <div className={styles.qrContainer}>
                      {/* ✅ FIXED: Local QR generation - NO third-party API */}
                      {/* ✅ Using normalized otpauthUrl field */}
                      <QRCodeSVG
                        value={qrData.otpauthUrl}
                        size={200}
                        level="M"
                        className={styles.qrCode}
                      />
                      
                      <div className={styles.secretInfo}>
                        <p className={styles.secretLabel}>Setup Key:</p>
                        <code className={styles.secretCode}>{qrData.secret}</code>
                        <button
                          type="button"
                          onClick={copySecret}
                          className={styles.copyButton}
                          aria-label="Copy setup key"
                        >
                          Copy
                        </button>
                      </div>

                      <p className={styles.instructions}>
                        Scan this QR code with your authenticator app (Google Authenticator, 
                        Authy, or similar) or manually enter the setup key.
                      </p>
                    </div>

                    {/* ✅ Backup reminder */}
                    <div className={styles.backupReminder}>
                      <label className={styles.checkboxLabel}>
                        <input
                          type="checkbox"
                          checked={hasBackup}
                          onChange={(e) => setHasBackup(e.target.checked)}
                          className={styles.checkbox}
                        />
                        <span>
                          I have saved my backup codes in a secure location
                        </span>
                      </label>
                      <p className={styles.backupNote}>
                        ⚠️ Store your setup key safely. You'll need it to recover access 
                        if you lose your device.
                      </p>
                    </div>

                    <button
                      type="button"
                      className={styles.loginButton}
                      onClick={() => setStep('verify')}
                      disabled={!hasBackup}
                    >
                      Continue
                    </button>
                  </>
                ) : (
                  <div className={styles.loadingContent}>
                    <div className={styles.spinner} aria-label="Loading" />
                    <p>Loading enrollment data...</p>
                  </div>
                )}

                {verifyError && (
                  <p className={styles.apiError} role="alert">
                    {verifyError}
                  </p>
                )}
              </>
            )}

            {/* Step 2: Verify Code */}
            {step === 'verify' && (
              <form 
                onSubmit={handleVerifyEnroll} 
                className={styles.loginFormContainer}
                aria-label="Verify MFA enrollment"
              >
                <div className={styles.inputGroup}>
                  <label htmlFor="otp" className={styles.inputLabel}>
                    Authenticator Code
                  </label>
                  <div className={styles.inputWrapper}>
                    <input
                      id="otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter 6-digit code"
                      value={otp}
                      onChange={handleOtpChange}
                      className={`${styles.styledInput} ${
                        otpError || verifyError ? styles.error : ''
                      }`}
                      disabled={isLoading}
                      aria-invalid={!!(otpError || verifyError)}
                      aria-describedby={
                        otpError ? 'otp-error' : verifyError ? 'verify-error' : undefined
                      }
                    />
                  </div>
                  {otpError && (
                    <p id="otp-error" className={styles.errorMessage} role="alert">
                      {otpError}
                    </p>
                  )}
                  {verifyError && (
                    <p id="verify-error" className={styles.errorMessage} role="alert">
                      {verifyError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  className={styles.loginButton}
                  disabled={isLoading || otp.length < 6}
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

                <button
                  type="button"
                  className={`${styles.loginButton} ${styles.secondaryButton}`}
                  onClick={() => setStep('info')}
                  disabled={isLoading}
                >
                  Back
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MfaEnroll;