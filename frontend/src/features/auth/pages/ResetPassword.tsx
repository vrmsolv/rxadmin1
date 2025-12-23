/**
 * Reset Password Page
 * 
 * Location: src/features/auth/pages/ResetPassword.tsx
 * 
 * ✅ UPDATES:
 * - Uses transformed authService results (PasswordResetConfirmResult)
 * - Cleaner result handling with typed response
 * - Better error messaging
 * - Real-time password validation with visual feedback
 */

import React, { useState, useEffect } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { authService } from "../services/authService";
import loginStyles from "./Login.module.css";
import styles from "./ResetPassword.module.css";

// SVG Icons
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

const Spinner = () => <div className={loginStyles.spinner}></div>;

const ResetPassword: React.FC = () => {
  const [token, setToken] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [success, setSuccess] = useState<boolean>(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get("token");

    if (!tokenParam) {
      setError("Invalid or missing reset token. Please request a new password reset link.");
    } else {
      setToken(tokenParam);
    }
  }, []);

  const handleBackToLogin = () => navigate("/login", { replace: true });

  const validatePassword = (pwd: string): string[] => {
    const errors: string[] = [];
    if (pwd.length < 8) errors.push("Password must be at least 8 characters");
    if (pwd.length > 200) errors.push("Password must be at most 200 characters");
    if (!/[A-Z]/.test(pwd)) errors.push("Include at least one uppercase letter");
    if (!/\d/.test(pwd)) errors.push("Include at least one number");
    if (!/[^A-Za-z0-9]/.test(pwd)) errors.push("Include at least one special character");
    return errors;
  };

  const handlePasswordChange = (e: ChangeEvent<HTMLInputElement>) => {
    const newPassword = e.target.value;
    setPassword(newPassword);
    const errors = newPassword ? validatePassword(newPassword) : [];
    setValidationErrors(errors);
  };

  /**
   * ✅ UPDATED: Uses transformed PasswordResetConfirmResult
   */
  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    const errors = validatePassword(password);
    if (errors.length > 0) {
      setError(errors[0]);
      return;
    }

    setLoading(true);
    try {
      const result = await authService.resetPassword(token, password);
      
      if (result.success) {
        setSuccess(true);
        setTimeout(() => navigate("/login", { replace: true }), 2500);
      } else {
        setError(result.message || result.error || "Failed to reset password. Please try again.");
      }
    } catch (err) {
      console.error("Reset password error:", err);
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !loading && password === confirmPassword) {
      handleSubmit();
    }
  };

  if (success) {
    return (
      <div className={loginStyles.loginContent}>
        <div className={loginStyles.loginBackground}></div>
        <div className={loginStyles.flowingWaves}></div>
        <div className={loginStyles.loginGrid}>
          <div className={loginStyles.loginRow}>
            <div className={loginStyles.leftPanel}>
              <div className={loginStyles.hospitalLogo}>
                <img 
                  src="/images/md-and.svg.png" 
                  alt="Hospital Logo" 
                  className={loginStyles.logoImage} 
                />
              </div>
            </div>
            <div className={loginStyles.rightPanel}>
              <div className={styles.resetSuccess}>
                <div className={styles.checkCircle}>✓</div>
                <h2>Password Reset Successful!</h2>
                <p>Your password has been updated successfully.</p>
                <span>Redirecting to login...</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={loginStyles.loginContent}>
      <div className={loginStyles.loginBackground}></div>
      <div className={loginStyles.flowingWaves}></div>

      <div className={loginStyles.loginGrid}>
        <div className={loginStyles.loginRow}>
          <div className={loginStyles.leftPanel}>
            <div className={loginStyles.hospitalLogo}>
              <img 
                src="/images/md-and.svg.png" 
                alt="Hospital Logo" 
                className={loginStyles.logoImage} 
              />
            </div>
          </div>

          <div className={loginStyles.rightPanel}>
            <div className={loginStyles.brandSection}>
              <div className={loginStyles.massLogo}>
                <img 
                  src="/images/mass-logo.png" 
                  alt="MASS" 
                  className={loginStyles.logoImage} 
                />
              </div>
              <span className={loginStyles.brandText}>MassRx</span>
            </div>

            <div className={loginStyles.welcomeSection}>
              <h1 className={loginStyles.welcomeTitle}>Reset Password</h1>
              <p className={loginStyles.welcomeSubtitle}>Enter your new password below</p>
            </div>

            <form onSubmit={handleSubmit} className={loginStyles.loginFormContainer}>
              {/* New Password */}
              <div className={loginStyles.inputGroup}>
                <label className={loginStyles.inputLabel}>New Password</label>
                <div className={loginStyles.inputWrapper}>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter new password"
                    value={password}
                    onChange={handlePasswordChange}
                    onKeyPress={handleKeyPress}
                    className={`${loginStyles.styledInput} ${error ? loginStyles.error : ""}`}
                    disabled={loading}
                  />
                  <button
                    type="button"
                    className={loginStyles.passwordToggle}
                    onClick={() => setShowPassword(!showPassword)}
                    disabled={loading}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>

                {password && (
                  <ul className={styles.requirementList}>
                    <li className={password.length >= 8 ? styles.valid : ""}>
                      At least 8 characters
                    </li>
                    <li className={/[A-Z]/.test(password) ? styles.valid : ""}>
                      One uppercase letter
                    </li>
                    <li className={/\d/.test(password) ? styles.valid : ""}>
                      One number
                    </li>
                    <li className={/[^A-Za-z0-9]/.test(password) ? styles.valid : ""}>
                      One special character
                    </li>
                  </ul>
                )}
              </div>

              {/* Confirm Password */}
              <div className={loginStyles.inputGroup}>
                <label className={loginStyles.inputLabel}>Confirm Password</label>
                <div className={loginStyles.inputWrapper}>
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="Confirm your new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onKeyPress={handleKeyPress}
                    className={`${loginStyles.styledInput} ${
                      password !== confirmPassword && confirmPassword ? loginStyles.error : ""
                    }`}
                    disabled={loading}
                  />
                  <button
                    type="button"
                    className={loginStyles.passwordToggle}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    disabled={loading}
                  >
                    {showConfirmPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
                {confirmPassword && password !== confirmPassword && (
                  <p className={loginStyles.errorMessageL}>Passwords do not match</p>
                )}
              </div>

              {error && <p className={loginStyles.errorMessageL}>{error}</p>}

              <button 
                type="submit" 
                className={loginStyles.loginButton} 
                disabled={loading}
              >
                {loading ? (
                  <div className={loginStyles.loadingContent}>
                    <Spinner />
                    <span>Resetting...</span>
                  </div>
                ) : (
                  "Reset Password"
                )}
              </button>

              <button 
                type="button" 
                className={loginStyles.loginButton} 
                onClick={handleBackToLogin} 
                disabled={loading}
              >
                Back to Login
              </button>

              <p className={styles.resetNote}>
                This link is valid for 30 minutes and can only be used once.
              </p>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;