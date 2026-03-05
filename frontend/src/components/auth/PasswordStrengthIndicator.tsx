/**
 * Password Strength Indicator Component
 * 
 * Location: src/features/auth/components/PasswordStrengthIndicator.tsx
 * 
 * Shows visual feedback for password strength requirements.
 * Used in Register and ResetPassword pages.
 */

import React from 'react';
import { checkPasswordStrength, VALIDATION_LIMITS } from '../../utils/validation';
import styles from './AuthLayout.module.css';

interface PasswordStrengthIndicatorProps {
  password: string;
}

/**
 * PasswordStrengthIndicator - Visual password strength feedback
 *
 * @example
 * <PasswordStrengthIndicator password={password} />
 */
export const PasswordStrengthIndicator: React.FC<PasswordStrengthIndicatorProps> = ({
  password,
}) => {
  if (!password) return null;

  const strength = checkPasswordStrength(password);
  const { requirements } = strength;

  // Calculate strength level (5 requirements now including maxLength)
  const metCount = Object.values(requirements).filter(Boolean).length;
  const strengthLevel =
    metCount >= 5 ? 'strong' :
    metCount === 4 ? 'good' :
    metCount === 3 ? 'fair' : 'weak';

  return (
    <div className={styles.strengthIndicator} aria-live="polite">
      {/* Visual strength bar */}
      <div className={styles.strengthBar} role="progressbar" aria-valuenow={metCount} aria-valuemin={0} aria-valuemax={5}>
        <div className={`${styles.strengthFill} ${styles[strengthLevel]}`} />
      </div>

      {/* Requirements checklist */}
      <ul className={styles.requirementList} aria-label="Password requirements">
        <li className={requirements.minLength ? styles.valid : ''}>
          At least {VALIDATION_LIMITS.PASSWORD_MIN} characters
        </li>
        <li className={requirements.hasUppercase ? styles.valid : ''}>
          One uppercase letter
        </li>
        <li className={requirements.hasNumber ? styles.valid : ''}>
          One number
        </li>
        <li className={requirements.hasSpecial ? styles.valid : ''}>
          One special character
        </li>
      </ul>
    </div>
  );
};

export default PasswordStrengthIndicator;