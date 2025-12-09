/**
 * Login Page
 * 
 * Location: src/features/auth/pages/Login.tsx
 * 
 * ✅ UPDATES:
 * - Uses transformed authService results (LoginResult)
 * - Cleaner result handling with typed flags
 * - Extracted validation logic to reusable functions
 * - Better error messaging
 * - Accessibility improvements (aria-labels, aria-live)
 */

import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { authService } from '../services/authService';
import { useAuth } from '../context/AuthContext';
import styles from './Login.module.css';

const Login: React.FC = () => {
  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  
  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const navigate = useNavigate();
  const { setPendingToken, setToken } = useAuth();

  // Clear tokens on mount
  useEffect(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('pendingToken');
  }, []);

  /**
   * ✅ Email validation
   */
  const validateEmail = (value: string): boolean => {
    if (!value.trim()) {
      setEmailError('');
      return false;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(value.trim())) {
      setEmailError('Please enter a valid email address');
      return false;
    }

    setEmailError('');
    return true;
  };

  /**
   * Handle email input change
   */
  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newEmail = e.target.value;
    setEmail(newEmail);
    if (emailError) setEmailError('');
  };

  /**
   * Handle password input change
   */
  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newPassword = e.target.value;
    setPassword(newPassword);
    if (passwordError) setPasswordError('');
  };

  /**
   * ✅ UPDATED: Uses transformed LoginResult
   */
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    // Reset errors
    let valid = true;
    setEmailError('');
    setPasswordError('');

    // Validate email
    if (!email.trim()) {
      setEmailError('Email is required');
      valid = false;
    } else if (!validateEmail(email)) {
      valid = false;
    }

    // Validate password
    if (!password.trim()) {
      setPasswordError('Password is required');
      valid = false;
    }

    if (!valid) return;

    // Login API call with transformed result
    setIsLoading(true);
    try {
      const result = await authService.login(email.trim(), password.trim());

      if (!result.success) {
        setPasswordError(result.error || 'Login failed. Please try again.');
        return;
      }

      // Handle MFA enrollment redirect
      if (result.requiresMfaEnrollment) {
        if (result.token) {
          setPendingToken(result.token);
        }
        navigate('/mfa/enroll', { replace: true });
        return;
      }

      // Handle MFA verification redirect
      if (result.requiresMfa) {
        if (result.token) {
          setPendingToken(result.token);
        }
        navigate('/mfa', { replace: true });
        return;
      }

      // Success - full authentication
      if (result.token) {
        setToken(result.token);
        navigate('/modules', { replace: true });
      } else {
        setPasswordError('Login succeeded but no token received');
      }
    } catch (err) {
      console.error('Login error:', err);
      setPasswordError('An unexpected error occurred. Please try again.');
    } finally {
      setIsLoading(false);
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

          {/* Right Panel - Login Form */}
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
              <h1 className={styles.welcomeTitle}>Welcome Back</h1>
              <p className={styles.welcomeSubtitle}>
                Enter your email/ID and password to access your account
              </p>
            </div>

            {/* Login Form */}
            <form 
              onSubmit={handleLogin} 
              className={styles.loginFormContainer} 
              noValidate
              aria-label="Login form"
            >
              {/* Email Input */}
              <div className={styles.inputGroup}>
                <label htmlFor="email" className={styles.inputLabel}>
                  Email/ID
                </label>
                <div className={styles.inputWrapper}>
                  <input
                    id="email"
                    type="email"
                    placeholder="Enter email"
                    value={email}
                    onChange={handleEmailChange}
                    onBlur={() => validateEmail(email)}
                    className={`${styles.styledInput} ${emailError ? styles.error : ''}`}
                    disabled={isLoading}
                    aria-invalid={!!emailError}
                    aria-describedby={emailError ? 'email-error' : undefined}
                  />
                  {emailError && (
                    <p 
                      id="email-error" 
                      className={styles.errorMessageL}
                      role="alert"
                    >
                      {emailError}
                    </p>
                  )}
                </div>
              </div>

              {/* Password Input */}
              <div className={styles.inputGroup}>
                <label htmlFor="password" className={styles.inputLabel}>
                  Password
                </label>
                <div className={styles.inputWrapper}>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={handlePasswordChange}
                    className={`${styles.styledInput} ${passwordError ? styles.error : ''}`}
                    disabled={isLoading}
                    aria-invalid={!!passwordError}
                    aria-describedby={passwordError ? 'password-error' : undefined}
                  />
                  {passwordError && (
                    <p 
                      id="password-error" 
                      className={styles.errorMessageL}
                      role="alert"
                    >
                      {passwordError}
                    </p>
                  )}

                  {/* Password Toggle */}
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className={styles.passwordToggle}
                    disabled={isLoading}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {/* Forgot Password */}
              <div className={styles.formExtras}>
                <div className={styles.forgotPassword}>
                  <Link to="/forgot-password">Forgot Password?</Link>
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                className={styles.loginButton}
                disabled={isLoading}
                aria-busy={isLoading}
              >
                {isLoading ? (
                  <div className={styles.loadingContent}>
                    <div className={styles.spinner} aria-hidden="true" />
                    <span>Signing in...</span>
                  </div>
                ) : (
                  'Login'
                )}
              </button>
            </form>

            {/* ✅ Screen reader announcement for loading */}
            {isLoading && (
              <div className="sr-only" aria-live="polite" aria-atomic="true">
                Signing in, please wait
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;