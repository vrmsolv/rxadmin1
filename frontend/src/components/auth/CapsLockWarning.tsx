/**
 * Caps Lock Warning Component
 * 
 * Location: src/features/auth/components/CapsLockWarning.tsx
 * 
 * Shows warning when Caps Lock is on during password entry.
 */

import React, { useState, useEffect } from 'react';
import styles from './AuthLayout.module.css';

interface CapsLockWarningProps {
  /** Whether to show the warning (controlled externally) */
  show?: boolean;
}

/**
 * Hook to detect Caps Lock state
 */
export const useCapsLock = () => {
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.getModifierState) {
        setIsCapsLockOn(e.getModifierState('CapsLock'));
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.getModifierState) {
        setIsCapsLockOn(e.getModifierState('CapsLock'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  return isCapsLockOn;
};

/**
 * CapsLockWarning - Visual warning when Caps Lock is on
 * 
 * @example
 * const isCapsLockOn = useCapsLock();
 * <CapsLockWarning show={isCapsLockOn && isPasswordFieldFocused} />
 */
export const CapsLockWarning: React.FC<CapsLockWarningProps> = ({ show }) => {
  if (!show) return null;

  return (
    <div className={styles.capsLockWarning} role="alert" aria-live="polite">
      <svg 
        width="14" 
        height="14" 
        viewBox="0 0 24 24" 
        fill="none" 
        stroke="currentColor" 
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
      </svg>
      <span>Caps Lock is on</span>
    </div>
  );
};

export default CapsLockWarning;