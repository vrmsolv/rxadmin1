/**
 * Offline Indicator Component
 * 
 * Location: src/features/auth/components/OfflineIndicator.tsx
 * 
 * Detects network status and shows banner when offline.
 * Auto-hides when back online with success message.
 */

import React, { useState, useEffect } from 'react';
import styles from '../auth/AuthLayout.module.css';

/**
 * Hook to detect online/offline status
 */
export const useOnlineStatus = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!navigator.onLine) return;
      // Track that we came back online
      setWasOffline(true);
      // Clear the "back online" state after 3 seconds
      setTimeout(() => setWasOffline(false), 3000);
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return { isOnline, wasOffline };
};

/**
 * OfflineIndicator - Shows banner when offline
 * 
 * @example
 * <OfflineIndicator />
 */
export const OfflineIndicator: React.FC = () => {
  const { isOnline, wasOffline } = useOnlineStatus();

  // Show nothing if online and wasn't recently offline
  if (isOnline && !wasOffline) return null;

  return (
    <div 
      className={`${styles.offlineBanner} ${isOnline ? styles.online : ''}`}
      role="alert"
      aria-live="assertive"
    >
      {isOnline ? (
        <>
          <svg 
            className={styles.offlineIcon} 
            viewBox="0 0 24 24" 
            fill="none" 
            stroke="currentColor" 
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>You're back online!</span>
        </>
      ) : (
        <>
          <svg 
            className={styles.offlineIcon} 
            viewBox="0 0 24 24" 
            fill="none" 
            stroke="currentColor" 
            strokeWidth="2"
            aria-hidden="true"
          >
            <line x1="1" y1="1" x2="23" y2="23" />
            <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
            <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
            <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
            <line x1="12" y1="20" x2="12.01" y2="20" />
          </svg>
          <span>You're offline. Please check your internet connection.</span>
        </>
      )}
    </div>
  );
};

export default OfflineIndicator;