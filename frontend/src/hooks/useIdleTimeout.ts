/**
 * Idle Timeout Hook
 *
 * Tracks user activity (mouse, keyboard, scroll, click) and triggers
 * a warning/logout after a period of inactivity.
 *
 * Configuration:
 * - IDLE_TIMEOUT_MS: 15 minutes (when to show warning)
 * - WARNING_DURATION_MS: 2 minutes (how long warning shows before logout)
 *
 * Usage:
 * ------
 * const {
 *   isIdle,
 *   showWarning,
 *   remainingSeconds,
 *   resetIdleTimer
 * } = useIdleTimeout({
 *   onLogout: () => logout(),
 *   enabled: isAuthenticated
 * });
 */

import { useState, useEffect, useCallback, useRef } from 'react';

// Configuration
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes until warning
const WARNING_DURATION_MS = 2 * 60 * 1000; // 2 minutes warning before logout

// Events that count as user activity
const ACTIVITY_EVENTS = [
  'mousedown',
  'mousemove',
  'keydown',
  'scroll',
  'touchstart',
  'click',
] as const;

interface UseIdleTimeoutOptions {
  /** Called when user should be logged out (after warning expires) */
  onLogout: () => void;
  /** Whether idle tracking is enabled (typically: isAuthenticated) */
  enabled: boolean;
  /** Optional: Override idle timeout in ms (default: 15 min) */
  idleTimeoutMs?: number;
  /** Optional: Override warning duration in ms (default: 2 min) */
  warningDurationMs?: number;
}

interface UseIdleTimeoutReturn {
  /** Whether user is currently idle (no activity for IDLE_TIMEOUT_MS) */
  isIdle: boolean;
  /** Whether the warning modal should be shown */
  showWarning: boolean;
  /** Seconds remaining before auto-logout (only valid when showWarning is true) */
  remainingSeconds: number;
  /** Manually reset the idle timer (e.g., after user clicks "Stay Logged In") */
  resetIdleTimer: () => void;
}

export function useIdleTimeout({
  onLogout,
  enabled,
  idleTimeoutMs = IDLE_TIMEOUT_MS,
  warningDurationMs = WARNING_DURATION_MS,
}: UseIdleTimeoutOptions): UseIdleTimeoutReturn {
  const [isIdle, setIsIdle] = useState(false);
  const [showWarning, setShowWarning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  // Refs to track timers (don't cause re-renders)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warningTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const logoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Clear all timers
   */
  const clearAllTimers = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (warningTimerRef.current) {
      clearInterval(warningTimerRef.current);
      warningTimerRef.current = null;
    }
    if (logoutTimerRef.current) {
      clearTimeout(logoutTimerRef.current);
      logoutTimerRef.current = null;
    }
  }, []);

  /**
   * Reset idle timer - called on user activity or manually
   */
  const resetIdleTimer = useCallback(() => {
    // Clear existing timers
    clearAllTimers();

    // Reset state
    setIsIdle(false);
    setShowWarning(false);
    setRemainingSeconds(0);

    if (!enabled) return;

    // Start new idle timer
    idleTimerRef.current = setTimeout(() => {
      // User has been idle for IDLE_TIMEOUT_MS
      setIsIdle(true);
      setShowWarning(true);
      setRemainingSeconds(Math.floor(warningDurationMs / 1000));

      // Start countdown timer (updates every second)
      warningTimerRef.current = setInterval(() => {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            // Time's up - clear interval
            if (warningTimerRef.current) {
              clearInterval(warningTimerRef.current);
              warningTimerRef.current = null;
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);

      // Set logout timer for when warning expires
      logoutTimerRef.current = setTimeout(() => {
        onLogout();
      }, warningDurationMs);
    }, idleTimeoutMs);
  }, [enabled, idleTimeoutMs, warningDurationMs, onLogout, clearAllTimers]);

  /**
   * Activity handler - resets idle timer on any user activity
   */
  const handleActivity = useCallback(() => {
    // Only reset if not currently showing warning
    // (if warning is shown, user must click button to stay)
    if (!showWarning) {
      resetIdleTimer();
    }
  }, [showWarning, resetIdleTimer]);

  /**
   * Set up activity listeners
   */
  useEffect(() => {
    if (!enabled) {
      clearAllTimers();
      setIsIdle(false);
      setShowWarning(false);
      return;
    }

    // Add activity listeners
    ACTIVITY_EVENTS.forEach((event) => {
      window.addEventListener(event, handleActivity, { passive: true });
    });

    // Start initial idle timer
    resetIdleTimer();

    // Cleanup
    return () => {
      ACTIVITY_EVENTS.forEach((event) => {
        window.removeEventListener(event, handleActivity);
      });
      clearAllTimers();
    };
  }, [enabled, handleActivity, resetIdleTimer, clearAllTimers]);

  return {
    isIdle,
    showWarning,
    remainingSeconds,
    resetIdleTimer,
  };
}

export default useIdleTimeout;
