
/**
 * Auth Layout Component
 * 
 * Location: src/features/auth/components/AuthLayout.tsx
 * 
 * Shared layout wrapper for all auth pages:
 * - Login, Register, ForgotPassword, ResetPassword, MFA, MFAEnroll
 * 
 * Provides:
 * - Animated gradient background
 * - Left panel with client logo
 * - Right panel for form content
 * - Brand section
 * - Offline indicator
 * - Responsive design
 */

import React, { ReactNode } from 'react';
import { OfflineIndicator, useOnlineStatus } from '../common/OfflineIndicator';
import styles from './AuthLayout.module.css';

export interface AuthLayoutProps {
  /** Content to render in the right panel (form) */
  children: ReactNode;
  /** Page title (e.g., "Welcome Back", "Create Account") */
  title: string;
  /** Subtitle text below title */
  subtitle: string;
  /** Optional countdown text for MFA pages */
  countdown?: number;
  /** Brand name to display (default: "MassRx") */
  brandName?: string;
  /** Client logo URL (left panel) */
  clientLogoUrl?: string;
  /** Mass logo URL (right panel brand section) */
  massLogoUrl?: string;
  /** Show offline indicator (default: true) */
  showOfflineIndicator?: boolean;
  /** Additional class for page transitions */
  className?: string;
  /** Use compact layout for pages with more fields (default: false) */
  compact?: boolean;
  /** Page variant for specific styling (default: undefined) */
  variant?: 'login' | 'register' | 'mfa' | 'mfaEnroll' | 'forgotPassword' | 'resetPassword';
}

/**
 * AuthLayout - Shared layout for authentication pages
 * 
 * @example
 * <AuthLayout 
 *   title="Welcome Back" 
 *   subtitle="Enter your credentials to access your account"
 * >
 *   <form onSubmit={handleLogin}>
 *     // form fields
 *   </form>
 * </AuthLayout>
 */
export const AuthLayout: React.FC<AuthLayoutProps> = ({
  children,
  title,
  subtitle,
  countdown,
  brandName = 'MassRx',
  clientLogoUrl = '/images/md-and.svg.png',
  massLogoUrl = '/images/mass-logo.png',
  showOfflineIndicator = true,
  className = '',
  compact = false,
  variant,
}) => {
  const { isOnline } = useOnlineStatus();

  // Determine classes based on variant
  const isLogin = variant === 'login';
  const isRegister = variant === 'register';
  const isMfa = variant === 'mfa';
  const isMfaEnroll = variant === 'mfaEnroll';
  const isForgotPassword = variant === 'forgotPassword';
  const isResetPassword = variant === 'resetPassword';
  const rightPanelClasses = [
    styles.rightPanel,
    compact ? styles.rightPanelNoScrollbar : '',
    compact ? styles.rightPanelCompact : '',
    isLogin ? styles.rightPanelLogin : '',
    isRegister ? styles.rightPanelRegister : '',
    isMfa ? styles.rightPanelMfa : '',
    isMfaEnroll ? styles.rightPanelMfaEnroll : '',
    isForgotPassword ? styles.rightPanelForgotPassword : '',
    isResetPassword ? styles.rightPanelResetPassword : '',
  ].filter(Boolean).join(' ');

  const subtitleClasses = [
    compact ? styles.welcomeSubtitleCompact : styles.welcomeSubtitle,
    isLogin ? styles.welcomeSubtitleLogin : '',
    isRegister ? styles.welcomeSubtitleRegister : '',
    isMfa ? styles.welcomeSubtitleMfa : '',
    isMfaEnroll ? styles.welcomeSubtitleMfaEnroll : '',
    isForgotPassword ? styles.welcomeSubtitleForgotPassword : '',
    isResetPassword ? styles.welcomeSubtitleResetPassword : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={`${styles.authContent} ${!isOnline ? styles.hasOfflineBanner : ''} ${className}`}>
      {/* Offline Indicator */}
      {showOfflineIndicator && <OfflineIndicator />}

      {/* Background layers */}
      <div className={styles.authBackground} aria-hidden="true" />
      <div className={styles.flowingWaves} aria-hidden="true" />

      <div className={styles.authGrid}>
        <div className={styles.authRow}>
          {/* Left Panel - Client Logo */}
          <div className={styles.leftPanel}>
            <div className={styles.clientLogo}>
              <img
                src={clientLogoUrl}
                alt="Client Logo"
                className={styles.logoImage}
              />
            </div>
          </div>

          {/* Right Panel - Form Content */}
          <div className={rightPanelClasses}>
            {/* Brand Section */}
            <div className={styles.brandSection}>
              <div className={styles.massLogo}>
                <img
                  src={massLogoUrl}
                  alt="MASS Technologies"
                  className={styles.logoImage}
                />
              </div>
              <span className={styles.brandText}>{brandName}</span>
            </div>

            {/* Welcome/Title Section */}
            <div className={`${compact ? styles.welcomeSectionCompact : styles.welcomeSection} ${styles.fadeInUp}`}>
              <h1 className={compact ? styles.welcomeTitleCompact : styles.welcomeTitle}>{title}</h1>
              <p className={subtitleClasses}>{subtitle}</p>
              {countdown !== undefined && (
                <p className={styles.countdown}>
                  Session expires in <strong>{countdown}s</strong>
                </p>
              )}
            </div>

            {/* Form Content */}
            <div className={`${compact ? styles.formContainerCompact : styles.formContainer} ${styles.fadeInUp}`}>
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthLayout;