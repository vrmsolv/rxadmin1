/**
 * ModuleCard Component
 * 
 * Individual module card with hover effects, color-coded branding,
 * and active/inactive states.
 * 
 * Features:
 * - Color-coded based on module.color property
 * - Interactive hover effects with glow
 * - Accessible keyboard navigation
 * - Disabled state for inactive/unsubscribed modules
 * - Last visited badge
 * - Optional quick stats display
 * 
 * Performance:
 * - Memoized to prevent unnecessary re-renders
 * - useCallback for stable event handlers
 * 
 * @module components/ModuleCard
 */

import React, { memo, useCallback, useState } from 'react';
import type { Module, ModuleStats } from '../types/module.types';
import styles from './ModuleCard.module.css';

/**
 * ModuleCard Component Props
 */
interface ModuleCardProps {
  /** Module data to display */
  module: Module;
  
  /** Click handler for card selection */
  onClick: (module: Module) => void;
  
  /** Optional disabled state (overrides module.status check) */
  disabled?: boolean;
  
  /** Whether this is the last visited module */
  isLastVisited?: boolean;
  
  /** Whether to show quick stats */
  showStats?: boolean;
}

/**
 * PLACEHOLDER: Quick Stats Data
 * TODO: Remove or implement based on team decision
 * To remove: Delete MODULE_STATS and stats rendering below
 */
const MODULE_STATS: Record<string, ModuleStats> = {
  rxasset: { label: '12 pending requests', highlight: true },
  rxplan: { label: '3 active plans', highlight: false },
  rxsimulate: { label: 'Last run: 2 days ago', highlight: false },
  rxorder: { label: '8 orders pending', highlight: true },
  rxdetect: { label: '2 anomalies detected', highlight: true },
  rxuse: { label: '1,247 items tracked', highlight: false },
  rxintegrate: { label: '5 systems connected', highlight: false },
  rxadmin: { label: '3 pending approvals', highlight: true },
  rxcatalog: { label: '892 items in catalog', highlight: true },
};
// END PLACEHOLDER

/**
 * Icons used in the card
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
    : '34, 175, 245'; // Default to primary blue
};

/**
 * Get icon letters from module name
 * Takes first letter of each word (max 2)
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
  disabled = false,
  isLastVisited = false,
  showStats = true,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  
  // Determine if card is active (can be clicked)
  const isActive = !disabled && module.status === 'active';
  
  // Get stats for this module (placeholder)
  const stats = MODULE_STATS[module.id];
  
  /**
   * Handle card click
   */
  const handleClick = useCallback(() => {
    if (isActive) {
      onClick(module);
    }
  }, [module, onClick, isActive]);

  /**
   * Handle keyboard interaction
   */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (isActive && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onClick(module);
      }
    },
    [module, onClick, isActive]
  );

  // CSS custom properties for color theming
  const cardStyle = {
    '--card-color': module.color,
    '--card-color-rgb': hexToRgb(module.color),
  } as React.CSSProperties;

  return (
    <div
      className={`
        ${styles.moduleCard} 
        ${isActive ? styles.active : styles.inactive}
        ${isHovered && isActive ? styles.hovered : ''}
        ${isLastVisited && isActive ? styles.lastVisited : ''}
      `}
      style={cardStyle}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      role="button"
      tabIndex={isActive ? 0 : -1}
      aria-label={isActive ? `Open ${module.name}` : `${module.name} - Upgrade required`}
      aria-disabled={!isActive}
    >
      {/* Last visited badge */}
      {isLastVisited && isActive && (
        <div className={styles.lastVisitedBadge}>
          <Icons.Clock /> Last visited
        </div>
      )}

      {/* Glow effect for active cards */}
      {isActive && <div className={styles.cardGlow} />}

      {/* Card content */}
      <div className={styles.cardInner}>
        {/* Module icon */}
        <div className={styles.cardIconWrapper}>
          <div className={styles.cardIcon}>
            <span>{getIconLetters(module.name)}</span>
          </div>
          {!isActive && (
            <div className={styles.lockOverlay}>
              <Icons.Lock />
            </div>
          )}
        </div>

        {/* Module information */}
        <div className={styles.cardContent}>
          <h3 className={styles.cardTitle}>{module.name}</h3>
          <p className={styles.cardDescription}>{module.description}</p>

          {/* PLACEHOLDER: Quick Stats */}
          {/* TODO: Remove this block if team decides against quick stats */}
          {showStats && isActive && stats && (
            <div className={`${styles.cardStats} ${stats.highlight ? styles.highlight : ''}`}>
              <Icons.Zap />
              <span>{stats.label}</span>
            </div>
          )}
          {/* END PLACEHOLDER */}
        </div>

        {/* Card footer */}
        <div className={styles.cardFooter}>
          {isActive ? (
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
    prevProps.module.status === nextProps.module.status &&
    prevProps.onClick === nextProps.onClick &&
    prevProps.disabled === nextProps.disabled &&
    prevProps.isLastVisited === nextProps.isLastVisited &&
    prevProps.showStats === nextProps.showStats
  );
});

ModuleCard.displayName = 'ModuleCard';