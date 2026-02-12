/**
 * ModuleGrid Component
 * 
 * Grid container for displaying module cards with loading and error states.
 * 
 * @module components/ModuleGrid
 */

import React, { memo } from 'react';
import { ModuleCard } from './ModuleCard';
import type { ModuleGridProps } from '../../types/module.types';
import styles from './ModuleGrid.module.css';

const SKELETON_COUNT = 6;

/**
 * Loading Skeleton Component
 */
const LoadingSkeleton: React.FC = () => (
  <div className={styles.grid} aria-busy="true" aria-label="Loading modules">
    {Array.from({ length: SKELETON_COUNT }).map((_, index) => (
      <div key={index} className={styles.skeletonCard} aria-hidden="true">
        <div className={styles.skeletonIcon} />
        <div className={styles.skeletonContent}>
          <div className={styles.skeletonTitle} />
          <div className={styles.skeletonDescription} />
          <div className={styles.skeletonDescriptionShort} />
        </div>
        <div className={styles.skeletonFooter} />
      </div>
    ))}
  </div>
);

/**
 * Error Display Component
 */
const ErrorDisplay: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div className={styles.errorContainer} role="alert">
    <div className={styles.errorIcon} aria-hidden="true">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
    </div>
    <h3 className={styles.errorTitle}>Unable to Load Modules</h3>
    <p className={styles.errorMessage}>{message}</p>
    {onRetry && (
      <button onClick={onRetry} className={styles.retryButton} aria-label="Retry loading modules">
        Try Again
      </button>
    )}
  </div>
);

/**
 * Empty State Component
 */
const EmptyState: React.FC = () => (
  <div className={styles.emptyContainer}>
    <div className={styles.emptyIcon} aria-hidden="true">
      <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
        <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
        <line x1="12" y1="22.08" x2="12" y2="12"></line>
      </svg>
    </div>
    <h3 className={styles.emptyTitle}>No Modules Available</h3>
    <p className={styles.emptyMessage}>
      There are no modules available at this time.<br />
      Please contact your administrator for assistance.
    </p>
  </div>
);

/**
 * ModuleGrid Component
 */
const ModuleGridComponent: React.FC<ModuleGridProps> = ({
  modules,
  onModuleClick,
  isLoading = false,
  error = null,
  onRetry,
  lastVisitedId,
  showStats = true,
  checkLicense,
  checkRoleAccess,
  getBadgeCount,
  getModuleState,
}) => {
  if (isLoading) {
    return <LoadingSkeleton />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={onRetry} />;
  }

  if (modules.length === 0) {
    return <EmptyState />;
  }

  return (
    <div className={styles.grid} role="list" aria-label="Available modules">
      {modules.map((module) => {
        // Check license (controls visual state)
        // Use module.id (module_name) not module.name (display_name)
        const isLicensed = checkLicense ? checkLicense(module.id) : true;

        // Check role access (only if module has requiredRole)
        const hasRoleAccess = module.requiredRole && checkRoleAccess
          ? checkRoleAccess(module.requiredRole)
          : true;

        // Get badge count for this module (e.g., pending users for RxAdmin)
        const badgeCount = getBadgeCount ? getBadgeCount(module.id) : 0;

        // Get detailed module state (maintenance, expired, etc.)
        const moduleState = getModuleState ? getModuleState(module.id) : undefined;

        return (
          <ModuleCard
            key={module.id}
            module={module}
            onClick={onModuleClick}
            isLastVisited={module.id === lastVisitedId}
            showStats={showStats}
            isLicensed={isLicensed}
            hasRoleAccess={hasRoleAccess}
            badgeCount={badgeCount}
            moduleState={moduleState}
          />
        );
      })}
    </div>
  );
};

export const ModuleGrid = memo(ModuleGridComponent);

ModuleGrid.displayName = 'ModuleGrid';