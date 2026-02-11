/**
 * Session Expiry Warning Modal
 *
 * Shows a warning modal when the user's session is about to expire.
 * Allows the user to extend their session or logout.
 *
 * Usage:
 * ------
 * <SessionExpiryWarning
 *   isOpen={showWarning}
 *   remainingSeconds={remainingTime}
 *   onExtend={handleExtendSession}
 *   onLogout={handleLogout}
 * />
 */

import React, { useEffect, useState } from 'react';
import styles from './SessionExpiryWarning.module.css';

interface SessionExpiryWarningProps {
  isOpen: boolean;
  remainingSeconds: number;
  onExtend: () => void;
  onLogout: () => void;
  isExtending?: boolean;
}

export const SessionExpiryWarning: React.FC<SessionExpiryWarningProps> = ({
  isOpen,
  remainingSeconds,
  onExtend,
  onLogout,
  isExtending = false,
}) => {
  const [countdown, setCountdown] = useState(remainingSeconds);

  // Update countdown when remainingSeconds changes
  useEffect(() => {
    setCountdown(remainingSeconds);
  }, [remainingSeconds]);

  // Countdown timer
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

  // Auto-logout when countdown reaches 0
  useEffect(() => {
    if (isOpen && countdown === 0) {
      onLogout();
    }
  }, [isOpen, countdown, onLogout]);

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
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="session-warning-title">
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
            <polyline points="12 6 12 12 16 14" />
          </svg>
        </div>

        <h2 id="session-warning-title" className={styles.title}>
          Session Expiring Soon
        </h2>

        <p className={styles.message}>
          Your session will expire in{' '}
          <span className={styles.countdown}>{formatTime(countdown)}</span>.
        </p>

        <p className={styles.submessage}>
          Would you like to extend your session?
        </p>

        <div className={styles.buttons}>
          <button
            type="button"
            onClick={onExtend}
            disabled={isExtending}
            className={styles.extendButton}
            aria-busy={isExtending}
          >
            {isExtending ? (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                Extending...
              </>
            ) : (
              'Extend Session'
            )}
          </button>

          <button
            type="button"
            onClick={onLogout}
            disabled={isExtending}
            className={styles.logoutButton}
          >
            Logout Now
          </button>
        </div>
      </div>
    </div>
  );
};

export default SessionExpiryWarning;
