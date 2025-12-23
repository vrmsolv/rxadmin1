/**
 * Forgot Password Page
 * 
 * Location: src/features/auth/pages/ForgotPassword.tsx
 * 
 * ✅ UPDATES:
 * - Uses transformed authService results (PasswordResetRequestResult, PasswordResetConfirmResult)
 * - Cleaner result handling with typed responses
 * - Better error messaging based on emailFound flag
 * - Dual mode: Email request OR Password reset (based on URL token)
 */

import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { authService } from "../services/authService";
import { mfaService } from "../services/mfaService";
import styles from "./Login.module.css"; // CSS Module import

// Eye icons as SVG components
const EyeIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
);

// Simple CSS Spinner component using module styles
const Spinner = () => (
  <div className={styles.spinner}></div>
);

// Toast component
interface ToastProps {
  message: string;
  color: "danger" | "success";
  isOpen: boolean;
  onClose: () => void;
}

const Toast: React.FC<ToastProps> = ({ message, color, isOpen, onClose }) => {
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        onClose();
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className={`${styles.toast} ${color === "success" ? styles.success : styles.danger}`}>
      {message}
    </div>
  );
};

const ForgotPassword: React.FC = () => {
  // Email flow state
  const [email, setEmail] = useState("");
  
  // Reset password flow state
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [token, setToken] = useState("");
  
  // Common state
  const [isLoading, setIsLoading] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [toastColor, setToastColor] = useState<"danger" | "success">("danger");
  
  const navigate = useNavigate();
  const location = useLocation();

  // Determine which mode we're in based on URL token
  const isResetMode = !!token;

  useEffect(() => {
    // Check for token in URL query parameters
    const params = new URLSearchParams(location.search);
    const tokenParam = params.get("token");
    
    if (tokenParam) {
      setToken(tokenParam);
    }
  }, [location]);

  const showToastMessage = (msg: string, color: "danger" | "success" = "danger") => {
    setToastMessage(msg);
    setToastColor(color);
    setShowToast(true);
  };
  
  const handleBackToLogin = () => {
    navigate("/login", { replace: true });
  };

  /**
   * ✅ UPDATED: Uses transformed PasswordResetRequestResult
   */
  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!email.trim()) {
      showToastMessage("Please enter your registered email");
      return;
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      showToastMessage("Please enter a valid email address");
      return;
    }

    setIsLoading(true);
    
    try {
      const result = await authService.requestPasswordReset(email.trim());
      console.log("Forgot password result:", result);

      if (result.success) {
        showToastMessage(
          result.message || "Password reset link sent to your email",
          "success"
        );

        // Redirect back to login after success
        setTimeout(() => {
          navigate("/login", { replace: true });
        }, 2000);
      } else {
        // Handle specific error cases based on the result
        if (result.emailFound === false) {
          showToastMessage("Email not found. Please check your email or sign up.");
        } else if (result.error?.toLowerCase().includes("too many")) {
          showToastMessage("Too many requests. Please try again later.");
        } else {
          showToastMessage(result.message || result.error || "Failed to send reset link");
        }
      }
    } catch (err: any) {
      console.error("Forgot password error:", err);
      showToastMessage(err.message || "Network error. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * ✅ UPDATED: Uses transformed PasswordResetConfirmResult
   */
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validation
    if (!password.trim()) {
      showToastMessage("Password is required");
      return;
    }

    if (password.length < 8) {
      showToastMessage("Password must be at least 8 characters");
      return;
    }

    if (password !== confirmPassword) {
      showToastMessage("Passwords do not match");
      return;
    }

    if (!token) {
      showToastMessage("Invalid reset token");
      return;
    }

    setIsLoading(true);

    try {
      const result = await authService.resetPassword(token, password);

      if (result.success) {
        showToastMessage(
          result.message || "Password updated successfully! Redirecting to login...",
          "success"
        );

        // Redirect to login after success
        setTimeout(() => {
          navigate("/login", { replace: true });
        }, 2000);
      } else {
        showToastMessage(
          result.message || result.error || "Failed to reset password. The link may have expired."
        );
      }
    } catch (err: any) {
      console.error("Reset password error:", err);
      showToastMessage(err.message || "Network error. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={styles.loginContent}>
      <div className={styles.loginBackground}></div>
      <div className={styles.flowingWaves}></div>

      <div className={styles.loginGrid}>
        <div className={styles.loginRow}>
          {/* Left Panel - Branding */}
          <div className={styles.leftPanel}>
            <div className={styles.hospitalLogo}>
              <img
                src="/images/md-and.svg.png"
                alt="Hospital Logo"
                className={styles.logoImage}
              />
            </div>
          </div>

          {/* Right Panel - Forgot/Reset Password */}
          <div className={styles.rightPanel}>
            <div className={styles.brandSection}>
              <div className={styles.massLogo}>
                <img
                  src="/images/mass-logo.png"
                  alt="MASS Technologies"
                  className={styles.logoImage}
                />
              </div>
              <span className={styles.brandText}>MassRx</span>
            </div>

            <div className={styles.welcomeSection}>
              <h1 className={styles.welcomeTitle}>
                {isResetMode ? "Reset Password" : "Forgot Password"}
              </h1>
              <p className={styles.welcomeSubtitle}>
                {isResetMode 
                  ? "Enter your new password below" 
                  : "Enter your registered email to receive a reset link"}
              </p>
            </div>

            {/* Conditional Form Based on Mode */}
            {isResetMode ? (
              // RESET PASSWORD FORM (with token)
              <form onSubmit={handleResetPassword} className={styles.loginFormContainer} noValidate>
                {/* New Password */}
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>New Password</label>
                  <div className={styles.inputWrapper}>
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter new password (min 8 characters)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={styles.styledInput}
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className={styles.passwordToggle}
                      disabled={isLoading}
                    >
                      {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                  </div>
                </div>

                {/* Confirm Password */}
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>Confirm Password</label>
                  <div className={styles.inputWrapper}>
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      placeholder="Confirm your new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={styles.styledInput}
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className={styles.passwordToggle}
                      disabled={isLoading}
                    >
                      {showConfirmPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                  </div>
                </div>

                <button 
                  type="submit" 
                  className={styles.loginButton} 
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <div className={styles.loadingContent}>
                      <Spinner />
                      <span>Resetting...</span>
                    </div>
                  ) : (
                    "Reset Password"
                  )}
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
            ) : (
              // FORGOT PASSWORD FORM (email only)
              <form onSubmit={handleSendResetLink} className={styles.loginFormContainer} noValidate>
                <div className={styles.inputGroup}>
                  <label className={styles.inputLabel}>Email</label>
                  <div className={styles.inputWrapper}>
                    <input
                      type="email"
                      placeholder="Enter your registered email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={styles.styledInput}
                      disabled={isLoading}
                    />
                  </div>
                </div>

                <button 
                  type="submit" 
                  className={styles.loginButton} 
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <div className={styles.loadingContent}>
                      <Spinner />
                      <span>Sending...</span>
                    </div>
                  ) : (
                    "Send Reset Link"
                  )}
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
            )}
          </div>
        </div>
      </div>

      <Toast
        isOpen={showToast}
        onClose={() => setShowToast(false)}
        message={toastMessage}
        color={toastColor}
      />
    </div>
  );
};

export default ForgotPassword;