/**
 * ModuleCard Component
 * 
 * Individual module card with license-based visual states.
 * 
 * ============================================================================
 * OPTION C BEHAVIOR
 * ============================================================================
 * 
 * | State              | Visual           | Hover      | Clickable | Action        |
 * |--------------------|------------------|------------|-----------|---------------|
 * | Licensed + Role    | Active (colored) | Glow/lift  | Yes       | Navigate      |
 * | Licensed + No Role | Active (colored) | Glow/lift  | Yes       | Toast (role)  |
 * | Not Licensed       | Locked (grayed)  | None       | Yes       | Toast (sales) |
 * 
 * All cards are clickable. Visual state indicates access level.
 * Locked cards show toast on click instead of navigating.
 * 
 * @module components/ModuleCard
 */

import React, { memo, useCallback, useState } from 'react';
import type { Module, ModuleStats } from '../../types/module.types';
import styles from './ModuleCard.module.css';

/**
 * ModuleCard Component Props
 */
interface ModuleCardProps {
  /** Module data to display */
  module: Module;
  
  /** Click handler (fires for ALL cards) */
  onClick: (module: Module, isLicensed: boolean, hasRoleAccess: boolean) => void;
  
  /** Whether this is the last visited module */
  isLastVisited?: boolean;
  
  /** Whether to show quick stats */
  showStats?: boolean;
  
  /** Whether user has license for this module (controls visual state) */
  isLicensed?: boolean;
  
  /** Whether user has required role for this module */
  hasRoleAccess?: boolean;
}

/**
 * Quick Stats Placeholder
 *
 * Stats are shown as "No data yet" until backend stats API is implemented.
 *
 * FUTURE IMPLEMENTATION:
 * 1. Create statsService.ts to fetch per-module statistics
 * 2. Add GET /api/modules/{name}/stats endpoint to backend
 * 3. Pass real stats data via props or fetch in component
 * 4. Update this constant to be fetched dynamically
 *
 * Example future response:
 * { label: '12 pending requests', highlight: true }
 *
 * @see ModuleLanding.tsx showStats flag to enable/disable stats display
 */
const STATS_PLACEHOLDER: ModuleStats = {
  label: 'No data yet',
  highlight: false,
};

/**
 * Icons
 */
const Icons = {
  Lock: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
    </svg>
  ),
  Arrow: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="12" x2="19" y2="12"></line>
      <polyline points="12 5 19 12 12 19"></polyline>
    </svg>
  ),
  Sparkle: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0L14.59 9.41L24 12L14.59 14.59L12 24L9.41 14.59L0 12L9.41 9.41L12 0Z"/>
    </svg>
  ),
  Clock: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"></circle>
      <polyline points="12 6 12 12 16 14"></polyline>
    </svg>
  ),
  Zap: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
    </svg>
  ),
};

/**
 * Convert hex color to RGB string for CSS variables
 */
const hexToRgb = (hex: string): string => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result 
    ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
    : '34, 175, 245';
};

/**
 * Get icon letters from module name
 */
const getIconLetters = (name: string): string => {
  const words = name.replace('Rx', 'Rx ').split(' ').filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.substring(0, 2).toUpperCase();
};

/**
 * ModuleCard Component
 */
const ModuleCardComponent: React.FC<ModuleCardProps> = ({
  module,
  onClick,
  isLastVisited = false,
  showStats = true,
  isLicensed = true,
  hasRoleAccess = true,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  
  // Visual state based on LICENSE only
  // Role check happens on click, not visually
  const isVisuallyActive = isLicensed;

  /**
   * Get stats for this module
   *
   * Currently returns placeholder. When stats API is implemented,
   * this could fetch real data or receive stats via props.
   */
  const stats = STATS_PLACEHOLDER;
  
  /**
   * Handle card click - ALWAYS fires, parent handles access logic
   */
  const handleClick = useCallback(() => {
    onClick(module, isLicensed, hasRoleAccess);
  }, [module, onClick, isLicensed, hasRoleAccess]);

  /**
   * Handle keyboard interaction
   */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onClick(module, isLicensed, hasRoleAccess);
      }
    },
    [module, onClick, isLicensed, hasRoleAccess]
  );

  // CSS custom properties for color theming
  const cardStyle = {
    '--card-color': module.color,
    '--card-color-rgb': hexToRgb(module.color),
  } as React.CSSProperties;

  // Aria label
  const getAriaLabel = (): string => {
    if (!isLicensed) return `${module.name} - License required, click for details`;
    if (!hasRoleAccess) return `${module.name} - Admin access required, click for details`;
    return `Open ${module.name}`;
  };

  return (
    <div
      className={`
        ${styles.moduleCard} 
        ${isVisuallyActive ? styles.active : styles.locked}
        ${isHovered && isVisuallyActive ? styles.hovered : ''}
        ${isLastVisited && isVisuallyActive ? styles.lastVisited : ''}
      `}
      style={cardStyle}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      role="button"
      tabIndex={0}
      aria-label={getAriaLabel()}
    >
      {/* Last visited badge - only for licensed modules */}
      {isLastVisited && isVisuallyActive && (
        <div className={styles.lastVisitedBadge}>
          <Icons.Clock /> Last visited
        </div>
      )}

      {/* Glow effect - only for licensed cards */}
      {isVisuallyActive && <div className={styles.cardGlow} />}

      {/* Card content */}
      <div className={styles.cardInner}>
        {/* Module icon */}
        <div className={styles.cardIconWrapper}>
          <div className={styles.cardIcon}>
            <span>{getIconLetters(module.name)}</span>
          </div>
          {/* Lock overlay - only for unlicensed */}
          {!isVisuallyActive && (
            <div className={styles.lockOverlay}>
              <Icons.Lock />
            </div>
          )}
        </div>

        {/* Module information */}
        <div className={styles.cardContent}>
          <h3 className={styles.cardTitle}>{module.name}</h3>
          <p className={styles.cardDescription}>{module.description}</p>

          {/* Quick Stats - only for licensed */}
          {showStats && isVisuallyActive && stats && (
            <div className={`${styles.cardStats} ${stats.highlight ? styles.highlight : ''}`}>
              <Icons.Zap />
              <span>{stats.label}</span>
            </div>
          )}
        </div>

        {/* Card footer */}
        <div className={styles.cardFooter}>
          {isVisuallyActive ? (
            <div className={styles.cardAction}>
              <span>Open Module</span>
              <Icons.Arrow />
            </div>
          ) : (
            <div className={styles.cardUpgrade}>
              <Icons.Sparkle />
              <span>Contact sales to unlock</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Memoized ModuleCard Component
 */
export const ModuleCard = memo(ModuleCardComponent, (prevProps, nextProps) => {
  return (
    prevProps.module.id === nextProps.module.id &&
    prevProps.onClick === nextProps.onClick &&
    prevProps.isLastVisited === nextProps.isLastVisited &&
    prevProps.showStats === nextProps.showStats &&
    prevProps.isLicensed === nextProps.isLicensed &&
    prevProps.hasRoleAccess === nextProps.hasRoleAccess
  );
});

ModuleCard.displayName = 'ModuleCard';