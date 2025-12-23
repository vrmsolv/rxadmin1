/**
 * Register Page
 * 
 * Location: src/features/auth/pages/Register.tsx
 * 
 * ✅ UPDATES:
 * - Uses transformed authService results (RegisterResult)
 * - Cleaner result handling with typed response
 * - Password matching validated properly on both fields
 * - No alert() - uses navigation message instead
 * - Better error handling
 * - Accessibility improvements
 */

import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { authService } from '../services/authService';
import styles from './Register.module.css';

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

  const navigate = useNavigate();

  /**
   * Email validation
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
   * Password validation
   */
  const validatePassword = (value: string): boolean => {
    if (!value) {
      setPasswordError('');
      return false;
    }

    if (value.length < 8) {
      setPasswordError('Password must be at least 8 characters');
      return false;
    }

    setPasswordError('');
    return true;
  };

  /**
   * ✅ FIXED: Re-validate both password fields when either changes
   */
  const validatePasswordMatch = (): boolean => {
    if (!confirmPassword) {
      setConfirmPasswordError('');
      return false;
    }

    if (confirmPassword !== password) {
      setConfirmPasswordError('Passwords do not match');
      return false;
    }

    setConfirmPasswordError('');
    return true;
  };

  /**
   * Handle email change
   */
  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(e.target.value);
    if (emailError) setEmailError('');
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
   * ✅ UPDATED: Uses transformed RegisterResult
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
    } else if (!validateEmail(email)) {
      valid = false;
    }

    // Client ID validation
    if (!clientId.trim()) {
      setClientIdError('Client ID is required');
      valid = false;
    }

    // Password validation
    if (!password.trim()) {
      setPasswordError('Password is required');
      valid = false;
    } else if (password.length < 8) {
      setPasswordError('Password must be at least 8 characters');
      valid = false;
    }

    // Confirm password validation
    if (!confirmPassword.trim()) {
      setConfirmPasswordError('Please confirm your password');
      valid = false;
    } else if (password !== confirmPassword) {
      setConfirmPasswordError('Passwords do not match');
      valid = false;
    }

    if (!valid) return;

    // API request with transformed result
    setIsLoading(true);
    try {
      const result = await authService.register({
        email: email.trim(),
        client_id: clientId.trim(),
        password: password.trim(),
      });

      if (result.success) {
        // ✅ FIXED: Navigate with success state instead of alert
        navigate('/', { 
          replace: true, 
          state: { 
            message: result.message || 'Registration successful! Please log in.',
            type: 'success'
          } 
        });
      } else {
        setPasswordError(result.error || 'Registration failed');
      }
    } catch (err) {
      console.error('Registration error:', err);
      setPasswordError('An unexpected error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={styles.registerContent}>
      {/* Background layers */}
      <div className={styles.registerBackground} />
      <div className={styles.flowingWaves} />

      <div className={styles.registerGrid}>
        <div className={styles.registerRow}>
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

          {/* Right Panel - Registration Form */}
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
              <h1 className={styles.welcomeTitle}>Create Account</h1>
              <p className={styles.welcomeSubtitle}>
                Enter your details to register for RxAsset
              </p>
            </div>

            {/* Registration Form */}
            <form 
              onSubmit={handleRegister} 
              className={styles.registerFormContainer} 
              noValidate
              aria-label="Registration form"
            >
              {/* Email Input */}
              <div className={styles.inputGroup}>
                <label htmlFor="email" className={styles.inputLabel}>
                  Email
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
                    <p id="email-error" className={styles.errorMessageL} role="alert">
                      {emailError}
                    </p>
                  )}
                </div>
              </div>

              {/* Client ID Input */}
              <div className={styles.inputGroup}>
                <label htmlFor="clientId" className={styles.inputLabel}>
                  Client ID
                </label>
                <div className={styles.inputWrapper}>
                  <input
                    id="clientId"
                    type="text"
                    placeholder="Enter client ID"
                    value={clientId}
                    onChange={handleClientIdChange}
                    className={`${styles.styledInput} ${clientIdError ? styles.error : ''}`}
                    disabled={isLoading}
                    aria-invalid={!!clientIdError}
                    aria-describedby={clientIdError ? 'clientId-error' : undefined}
                  />
                  {clientIdError && (
                    <p id="clientId-error" className={styles.errorMessageL} role="alert">
                      {clientIdError}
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
                    onBlur={() => validatePassword(password)}
                    className={`${styles.styledInput} ${passwordError ? styles.error : ''}`}
                    disabled={isLoading}
                    aria-invalid={!!passwordError}
                    aria-describedby={passwordError ? 'password-error' : undefined}
                  />
                  {passwordError && (
                    <p id="password-error" className={styles.errorMessageL} role="alert">
                      {passwordError}
                    </p>
                  )}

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

              {/* Confirm Password Input */}
              <div className={styles.inputGroup}>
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
                    onBlur={validatePasswordMatch}
                    className={`${styles.styledInput} ${confirmPasswordError ? styles.error : ''}`}
                    disabled={isLoading}
                    aria-invalid={!!confirmPasswordError}
                    aria-describedby={confirmPasswordError ? 'confirmPassword-error' : undefined}
                  />
                  {confirmPasswordError && (
                    <p id="confirmPassword-error" className={styles.errorMessageL} role="alert">
                      {confirmPasswordError}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className={styles.passwordToggle}
                    disabled={isLoading}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                className={styles.registerButton}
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
              <div className={styles.loginLink}>
                <p>
                  Already have an account? <Link to="/">Login here</Link>
                </p>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Register;