/**
 * Toast Notification System
 * 
 * A professional, non-blocking notification system to replace browser alerts.
 * Provides visual feedback for user actions across the entire application.
 * 
 * @module shared/components/Toast
 * @author RxAsset Team
 * @since 2.0.0
 * 
 * @example
 * // Basic usage in a component:
 * import { ToastContainer, useToast } from '../shared/components/Toast';
 * 
 * function MyComponent() {
 *   const { toasts, showSuccess, showError, removeToast } = useToast();
 *   
 *   const handleSave = async () => {
 *     try {
 *       await saveData();
 *       showSuccess('Data saved successfully');
 *     } catch (error) {
 *       showError('Failed to save data');
 *     }
 *   };
 *   
 *   return (
 *     <>
 *       <ToastContainer toasts={toasts} onRemove={removeToast} />
 *       <button onClick={handleSave}>Save</button>
 *     </>
 *   );
 * }
 */

import React, { useEffect, useCallback, useState } from 'react';
import styles from './Toast.module.css';

/**
 * Available toast notification types
 * Each type has its own color scheme and icon
 */
export type ToastType = 'success' | 'error' | 'warning' | 'info';

/**
 * Individual toast notification properties
 */
export interface ToastProps {
  /** The message to display in the toast */
  message: string;
  /** The type of notification (affects color and icon) */
  type?: ToastType;
  /** Duration in milliseconds before auto-dismiss (0 = no auto-dismiss) */
  duration?: number;
  /** Callback when toast is closed (manually or automatically) */
  onClose: () => void;
}

/**
 * Single Toast Component
 * 
 * Displays an individual toast notification with auto-dismiss capability.
 * Users can also manually close by clicking the X button.
 * 
 * @param {ToastProps} props - Toast configuration
 * @returns {JSX.Element} Rendered toast notification
 */
export const Toast: React.FC<ToastProps> = ({ 
  message, 
  type = 'info', 
  duration = 3000, 
  onClose 
}) => {
  // Auto-dismiss after specified duration
  useEffect(() => {
    if (duration > 0) {
      const timer = setTimeout(onClose, duration);
      return () => clearTimeout(timer);
    }
  }, [duration, onClose]);

  /**
   * Get the appropriate icon for the toast type
   * @returns {string} Unicode icon character
   */
  const getIcon = (): string => {
    switch (type) {
      case 'success': return '✓';
      case 'error': return '✕';
      case 'warning': return '⚠';
      case 'info': return 'ℹ';
      default: return 'ℹ';
    }
  };

  return (
    <div className={`${styles.toast} ${styles[type]}`} role="alert" aria-live="polite">
      <div className={styles.icon} aria-hidden="true">
        {getIcon()}
      </div>
      <div className={styles.message}>{message}</div>
      <button 
        className={styles.closeBtn} 
        onClick={onClose}
        aria-label="Close notification"
        type="button"
      >
        ×
      </button>
    </div>
  );
};

/**
 * Toast data structure for managing multiple toasts
 */
interface ToastData {
  /** Unique identifier for the toast */
  id: string;
  /** Message to display */
  message: string;
  /** Toast type (success, error, etc.) */
  type: ToastType;
}

/**
 * Toast Container properties
 */
export interface ToastContainerProps {
  /** Array of active toasts to display */
  toasts: ToastData[];
  /** Callback to remove a toast by ID */
  onRemove: (id: string) => void;
}

/**
 * Toast Container Component
 * 
 * Manages and displays multiple toast notifications in a stack.
 * Typically placed at the root of your page component.
 * 
 * @param {ToastContainerProps} props - Container configuration
 * @returns {JSX.Element} Container with all active toasts
 */
export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onRemove }) => {
  // Don't render container if no toasts
  if (toasts.length === 0) return null;

  return (
    <div className={styles.toastContainer} aria-live="polite" aria-atomic="false">
      {toasts.map(toast => (
        <Toast
          key={toast.id}
          message={toast.message}
          type={toast.type}
          onClose={() => onRemove(toast.id)}
        />
      ))}
    </div>
  );
};

/**
 * Return type for the useToast hook
 */
interface UseToastReturn {
  /** Array of currently active toasts */
  toasts: ToastData[];
  /** Show a toast with custom message and type */
  showToast: (message: string, type?: ToastType) => void;
  /** Remove a specific toast by ID */
  removeToast: (id: string) => void;
  /** Convenience method to show success toast */
  showSuccess: (msg: string) => void;
  /** Convenience method to show error toast */
  showError: (msg: string) => void;
  /** Convenience method to show warning toast */
  showWarning: (msg: string) => void;
  /** Convenience method to show info toast */
  showInfo: (msg: string) => void;
}

/**
 * useToast Hook
 * 
 * Custom React hook for managing toast notifications in your component.
 * Provides methods to show/hide toasts and tracks active toasts.
 * 
 * @returns {UseToastReturn} Toast management methods and state
 * 
 * @example
 * function MyComponent() {
 *   const { toasts, showSuccess, showError, removeToast } = useToast();
 *   
 *   // Use in your event handlers
 *   const handleSubmit = async () => {
 *     try {
 *       await api.submit();
 *       showSuccess('Submitted successfully!');
 *     } catch (error) {
 *       showError('Submission failed. Please try again.');
 *     }
 *   };
 *   
 *   return (
 *     <>
 *       <ToastContainer toasts={toasts} onRemove={removeToast} />
 *       <button onClick={handleSubmit}>Submit</button>
 *     </>
 *   );
 * }
 */
export const useToast = (): UseToastReturn => {
  const [toasts, setToasts] = useState<ToastData[]>([]);

  /**
   * Show a new toast notification
   * @param {string} message - The message to display
   * @param {ToastType} type - The type of toast (default: 'info')
   */
  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    // Generate unique ID using timestamp and random number
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    setToasts(prev => [...prev, { id, message, type }]);
  }, []);

  /**
   * Remove a toast by its ID
   * @param {string} id - The unique ID of the toast to remove
   */
  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Convenience methods for common toast types
  const showSuccess = useCallback((msg: string) => showToast(msg, 'success'), [showToast]);
  const showError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const showWarning = useCallback((msg: string) => showToast(msg, 'warning'), [showToast]);
  const showInfo = useCallback((msg: string) => showToast(msg, 'info'), [showToast]);

  return {
    toasts,
    showToast,
    removeToast,
    showSuccess,
    showError,
    showWarning,
    showInfo,
  };
};