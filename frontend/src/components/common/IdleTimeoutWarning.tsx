/**
 * Idle Timeout Warning Modal
 *
 * Shows a warning modal when the user has been inactive and is about to be logged out.
 * Allows the user to stay logged in or logout immediately.
 *
 * Usage:
 * ------
 * <IdleTimeoutWarning
 *   isOpen={showWarning}
 *   remainingSeconds={remainingTime}
 *   onStayLoggedIn={handleStayLoggedIn}
 *   onLogout={handleLogout}
 * />
 */

import React, { useEffect, useState } from 'react';
import styles from './SessionExpiryWarning.module.css'; // Reuse same styles

interface IdleTimeoutWarningProps {
  isOpen: boolean;
  remainingSeconds: number;
  onStayLoggedIn: () => void;
  onLogout: () => void;
}

export const IdleTimeoutWarning: React.FC<IdleTimeoutWarningProps> = ({
  isOpen,
  remainingSeconds,
  onStayLoggedIn,
  onLogout,
}) => {
  const [countdown, setCountdown] = useState(remainingSeconds);

  // Update countdown when remainingSeconds changes
  useEffect(() => {
    setCountdown(remainingSeconds);
  }, [remainingSeconds]);

  // Countdown timer (visual only - actual logout is handled by useIdleTimeout)
  useEffect(() => {
    if (!isOpen || countdown <= 0) return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isOpen, countdown]);

  if (!isOpen) return null;

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) {
      return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
    return `${secs} seconds`;
  };

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="idle-warning-title">
      <div className={styles.modal}>
        <div className={styles.iconWrapper}>
          <svg
            className={styles.icon}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>

        <h2 id="idle-warning-title" className={styles.title}>
          Are you still there?
        </h2>

        <p className={styles.message}>
          You&apos;ve been inactive. For your security, you&apos;ll be logged out in{' '}
          <span className={styles.countdown}>{formatTime(countdown)}</span>.
        </p>

        <p className={styles.submessage}>
          Click below to stay logged in.
        </p>

        <div className={styles.buttons}>
          <button
            type="button"
            onClick={onStayLoggedIn}
            className={styles.extendButton}
          >
            Stay Logged In
          </button>

          <button
            type="button"
            onClick={onLogout}
            className={styles.logoutButton}
          >
            Logout Now
          </button>
        </div>
      </div>
    </div>
  );
};

export default IdleTimeoutWarning;
