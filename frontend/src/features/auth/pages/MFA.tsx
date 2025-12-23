/**
 * MFA Component
 * 
 * Location: src/features/auth/pages/MFA.tsx
 * 
 * ✅ UPDATES:
 * - Uses transformed mfaService results (MfaVerifyResult, EmailOtpResult)
 * - Cleaner result handling with typed responses
 * - Better error messaging
 * 
 * This page handles Multi-Factor Authentication (MFA) for users after login.
 * Users can:
 * - Enter a 6-digit authenticator code
 * - Request an email OTP if they don't have the app code
 * - See a countdown timer for session expiration
 * - Handle verification errors and expired sessions
 * 
 * Key technologies:
 * - React hooks (useState, useEffect)
 * - React Router (useNavigate) for navigation
 * - AuthContext (useAuth) for login/logout token management
 * - mfaService for backend MFA API calls with transformation layer
 */

import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { mfaService } from "../services/mfaService";
import styles from "./MFA.module.css";
import { useAuth } from "../context/AuthContext";

interface ToastState {
  show: boolean;
  message: string;
  type: "success" | "danger" | "warning";
}

const MFA: React.FC = () => {
  // --- Form state ---
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [verifyError, setVerifyError] = useState("");

  // --- Loading & Toast ---
  const [isLoading, setIsLoading] = useState(false);
  const [toast, setToast] = useState<ToastState>({ 
    show: false, 
    message: "", 
    type: "danger" 
  });

  // --- Countdown Timer ---
  const [countdown, setCountdown] = useState(300);

  // --- Email OTP cooldown ---
  const [otpCooldown, setOtpCooldown] = useState(0);

  const navigate = useNavigate();
  const { setToken, logout } = useAuth();

  const showToastMessage = (message: string, type: "success" | "danger" | "warning" = "danger") => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: "", type: "danger" }), 4000);
  };

  // --- Countdown effect ---
  useEffect(() => {
    if (countdown <= 0) {
      showToastMessage("Session expired. Please login again.");
      setTimeout(() => navigate("/login", { replace: true }), 1500);
      return;
    }

    const timer = setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [countdown, navigate]);

  // --- OTP cooldown timer effect ---
  useEffect(() => {
    if (otpCooldown === 0) return;
    const timer = setInterval(() => setOtpCooldown((prev) => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  /**
   * ✅ UPDATED: Uses transformed MfaVerifyResult
   */
  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp.trim()) {
      showToastMessage("Please enter your code");
      return;
    }

    setIsLoading(true);
    try {
      const result = await mfaService.verifyMfa(otp.trim());

      if (result.success && result.token) {
        setToken(result.token);
        setVerifyError("");
        showToastMessage("Authentication successful!", "success");
        setTimeout(() => navigate("/modules", { replace: true }), 1000);
      } else {
        if (result.error?.toLowerCase().includes("expired")) {
          setVerifyError("Session expired. Please login again.");
          setTimeout(() => navigate("/login", { replace: true }), 1500);
        } else {
          setVerifyError(result.error || "Invalid authentication code.");
        }
      }
    } catch (err: any) {
      console.error("MFA verify error:", err);
      setVerifyError("Verification failed. Try again.");
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * ✅ UPDATED: Uses transformed EmailOtpResult
   */
  const handleEmailCode = async () => {
    if (isLoading || otpCooldown > 0) return;

    setIsLoading(true);
    showToastMessage("Requesting OTP...", "success");

    try {
      const result = await mfaService.requestEmailOtp();
      
      if (result.success) {
        showToastMessage(result.message || "OTP sent to your email.", "success");
        setOtpCooldown(90);
      } else {
        showToastMessage(result.error || "Failed to send OTP.");
      }
    } catch (err: any) {
      console.error("Email OTP error:", err);
      showToastMessage(err.message || "Error sending OTP.");
    } finally {
      setIsLoading(false);
    }
  };

  // Handle resend code (new session required)
  const handleResendCode = () => {
    localStorage.removeItem("token");
    showToastMessage("New session required. Please login again.", "warning");
    setTimeout(() => navigate("/login", { replace: true }), 1000);
  };

  const handleBackToLogin = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className={styles.loginContent}>
      <div className={styles.loginBackground}></div>
      <div className={styles.flowingWaves}></div>

      <div className={styles.loginGrid}>
        <div className={styles.loginRow}>
          <div className={styles.leftPanel}>
            <div className={styles.hospitalLogo}>
              <img
                src="/images/md-and.svg.png"
                alt="Hospital Logo"
                className={styles.logoImage}
              />
            </div>
          </div>

          <div className={styles.rightPanel}>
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

            <div className={styles.welcomeSection}>
              <h1 className={styles.welcomeTitle}>Multi-Factor Authentication</h1>
              <p className={styles.welcomeSubtitle}>
                Enter the 6-digit code from your Authenticator app or click below to receive it via email.
              </p>
              <p className={styles.countdown}>
                You'll be redirected to login in <strong>{countdown}s</strong>.
              </p>
            </div>

            <form onSubmit={handleVerify} className={styles.loginFormContainer}>
              <div className={styles.inputGroup}>
                <label className={styles.inputLabel}>Authentication Code</label>
                <div className={styles.inputWrapper}>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 6-digit code"
                    value={otp}
                    onChange={(e) => {
                      const onlyNums = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setOtp(onlyNums);

                      if (onlyNums.length > 0 && onlyNums.length < 6) {
                        setOtpError("Code must be 6 digits");
                      } else {
                        setOtpError("");
                      }
                      setVerifyError("");
                    }}
                    className={`${styles.styledInput} ${otpError || verifyError ? styles.error : ""}`}
                  />
                </div>
                {otpError && <p className={styles.errorMessage}>{otpError}</p>}
                {verifyError && <p className={styles.errorMessage}>{verifyError}</p>}
              </div>

              <button 
                type="submit" 
                className={styles.loginButton}
                disabled={isLoading}
              >
                {isLoading ? "Verifying..." : "Verify"}
              </button>

              <button
                type="button"
                className={styles.loginButton}
                onClick={handleEmailCode}
                disabled={isLoading || otpCooldown > 0}
              >
                {otpCooldown > 0 
                  ? `Retry in ${otpCooldown}s` 
                  : isLoading 
                  ? "Sending..." 
                  : "Email the Code"}
              </button>

              <button 
                type="button" 
                className={styles.loginButton} 
                onClick={handleBackToLogin}
                disabled={isLoading}
              >
                Back to Login
              </button>
            </form>
          </div>
        </div>
      </div>

      {toast.show && (
        <div className={`${styles.toast} ${styles[toast.type]}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
};

export default MFA;