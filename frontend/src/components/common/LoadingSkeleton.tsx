/**
 * Loading Skeleton Components
 * 
 * Location: src/features/auth/components/LoadingSkeleton.tsx
 * 
 * Skeleton placeholders that mimic content shape during loading.
 * More polished than spinners - shows expected content structure.
 */

import React from 'react';
import styles from '../auth/AuthLayout.module.css';

/**
 * Base skeleton element
 */
interface SkeletonProps {
  className?: string;
  width?: string | number;
  height?: string | number;
  borderRadius?: string | number;
  style?: React.CSSProperties;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className = '',
  width,
  height,
  borderRadius,
  style,
}) => {
  return (
    <div
      className={`${styles.skeleton} ${className}`}
      style={{
        width,
        height,
        borderRadius,
        ...style,
      }}
      aria-hidden="true"
    />
  );
};

/**
 * Skeleton for text input fields
 */
export const SkeletonInput: React.FC = () => (
  <div className={`${styles.skeleton} ${styles.skeletonInput}`} aria-hidden="true" />
);

/**
 * Skeleton for buttons
 */
export const SkeletonButton: React.FC = () => (
  <div className={`${styles.skeleton} ${styles.skeletonButton}`} aria-hidden="true" />
);

/**
 * Skeleton for single line text
 */
interface SkeletonTextProps {
  width?: string;
}

export const SkeletonText: React.FC<SkeletonTextProps> = ({ width = '60%' }) => (
  <div 
    className={`${styles.skeleton} ${styles.skeletonText}`} 
    style={{ width }}
    aria-hidden="true" 
  />
);

/**
 * Skeleton for page title
 */
export const SkeletonTitle: React.FC = () => (
  <div className={`${styles.skeleton} ${styles.skeletonTitle}`} aria-hidden="true" />
);

/**
 * Skeleton for QR code
 */
export const SkeletonQR: React.FC = () => (
  <div className={`${styles.skeleton} ${styles.skeletonQr}`} aria-hidden="true" />
);

/**
 * Full login form skeleton
 */
export const LoginFormSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading login form">
    <SkeletonInput />
    <SkeletonInput />
    <div style={{ height: '24px' }} />
    <SkeletonButton />
    <SkeletonText width="50%" />
    <span className={styles.srOnly}>Loading...</span>
  </div>
);

/**
 * Full register form skeleton
 */
export const RegisterFormSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading registration form">
    <SkeletonInput />
    <SkeletonInput />
    <SkeletonInput />
    <SkeletonInput />
    <div style={{ height: '16px' }} />
    <SkeletonButton />
    <SkeletonText width="50%" />
    <span className={styles.srOnly}>Loading...</span>
  </div>
);

/**
 * MFA enrollment skeleton (QR code step)
 */
export const MfaEnrollSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading MFA enrollment">
    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '24px' }}>
      <SkeletonQR />
    </div>
    <SkeletonText width="80%" />
    <div style={{ height: '16px' }} />
    <Skeleton height={44} width="100%" borderRadius={8} style={{ marginBottom: '24px' }} />
    <SkeletonButton />
    <span className={styles.srOnly}>Loading...</span>
  </div>
);

/**
 * MFA verification skeleton
 */
export const MfaVerifySkeleton: React.FC = () => (
  <div role="status" aria-label="Loading MFA verification">
    <SkeletonInput />
    <div style={{ height: '16px' }} />
    <SkeletonButton />
    <SkeletonButton />
    <span className={styles.srOnly}>Loading...</span>
  </div>
);

/**
 * Generic auth page skeleton
 */
export const AuthPageSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading page">
    <SkeletonInput />
    <div style={{ height: '16px' }} />
    <SkeletonButton />
    <span className={styles.srOnly}>Loading...</span>
  </div>
);

export default {
  Skeleton,
  SkeletonInput,
  SkeletonButton,
  SkeletonText,
  SkeletonTitle,
  SkeletonQR,
  LoginFormSkeleton,
  RegisterFormSkeleton,
  MfaEnrollSkeleton,
  MfaVerifySkeleton,
  AuthPageSkeleton,
};