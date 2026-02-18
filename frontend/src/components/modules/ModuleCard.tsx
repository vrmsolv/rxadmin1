/**
 * ModuleCard Component
 *
 * Individual module card with license-based visual states.
 *
 * ============================================================================
 * MODULE STATES
 * ============================================================================
 *
 * | State       | Visual           | Icon    | Footer Text              |
 * |-------------|------------------|---------|--------------------------|
 * | licensed    | Active (colored) | None    | "Open Module"            |
 * | no_license  | Locked (grayed)  | Lock    | "Contact sales to unlock"|
 * | expired     | Locked (grayed)  | Clock   | "License expired"        |
 * | suspended   | Locked (grayed)  | Pause   | "Access suspended"       |
 * | cancelled   | Locked (grayed)  | XCircle | "License cancelled"      |
 * | maintenance | Locked (grayed)  | Wrench  | "Under maintenance"      |
 *
 * All cards are clickable. Toast provides feedback for access denial.
 *
 * @module components/ModuleCard
 */

import React, { memo, useCallback, useState } from 'react';
import {
  Lock,
  ArrowRight,
  Sparkles,
  Clock,
  Zap,
  Wrench,
  PauseCircle,
  XCircle,
  Users,
  Box,
  BookOpen,
  CalendarDays,
  Activity,
  ShoppingCart,
  AlertTriangle,
  BarChart3,
  Link2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Module, ModuleStats, ModuleState, ModuleIconType } from '../../types/module.types';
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

  /** Badge count to display (e.g., pending users for RxAdmin) */
  badgeCount?: number;

  /** Module state for detailed rendering (maintenance, expired, etc.) */
  moduleState?: ModuleState;
}

/**
 * Quick Stats Placeholder
 */
const STATS_PLACEHOLDER: ModuleStats = {
  label: 'No data yet',
  highlight: false,
};

/**
 * State configuration for visual rendering
 */
const STATE_CONFIG: Record<ModuleState, {
  icon: React.ReactNode;
  footerText: string;
  ariaLabel: string;
}> = {
  licensed: {
    icon: null,
    footerText: 'Open Module',
    ariaLabel: 'Open',
  },
  no_license: {
    icon: <Lock size={14} strokeWidth={2.5} />,
    footerText: 'Contact sales to unlock',
    ariaLabel: 'License required, click for details',
  },
  expired: {
    icon: <Clock size={14} strokeWidth={2.5} />,
    footerText: 'License expired',
    ariaLabel: 'License expired, click for details',
  },
  suspended: {
    icon: <PauseCircle size={14} strokeWidth={2.5} />,
    footerText: 'Access suspended',
    ariaLabel: 'Access suspended, click for details',
  },
  cancelled: {
    icon: <XCircle size={14} strokeWidth={2.5} />,
    footerText: 'License cancelled',
    ariaLabel: 'License cancelled, click for details',
  },
  maintenance: {
    icon: <Wrench size={14} strokeWidth={2.5} />,
    footerText: 'Under maintenance',
    ariaLabel: 'Under maintenance, click for details',
  },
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
 * Module icon map: ModuleIconType → Lucide component
 * If a new module is added with an icon not in this map, letters are used as fallback.
 */
const MODULE_ICON_MAP: Partial<Record<ModuleIconType, LucideIcon>> = {
  admin: Users,
  asset: Box,
  catalog: BookOpen,
  plan: CalendarDays,
  simulate: Activity,
  order: ShoppingCart,
  detect: AlertTriangle,
  use: BarChart3,
  integrate: Link2,
};

/**
 * Get icon letters from module name (fallback when Lucide icon not available)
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
  badgeCount = 0,
  moduleState = 'licensed',
}) => {
  const [isHovered, setIsHovered] = useState(false);

  // Determine effective state (moduleState takes priority if provided)
  const effectiveState: ModuleState = moduleState !== 'licensed'
    ? moduleState
    : (isLicensed ? 'licensed' : 'no_license');

  // Visual state - only "licensed" is active
  const isVisuallyActive = effectiveState === 'licensed';

  // Get state configuration
  const stateConfig = STATE_CONFIG[effectiveState];

  /**
   * Get stats for this module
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
    if (!isVisuallyActive) {
      return `${module.name} - ${stateConfig.ariaLabel}`;
    }
    if (!hasRoleAccess) {
      return `${module.name} - Admin access required, click for details`;
    }
    return `Open ${module.name}`;
  };

  return (
    <div
      className={`
        ${styles.moduleCard}
        ${isVisuallyActive ? styles.active : styles.locked}
        ${isHovered && isVisuallyActive ? styles.hovered : ''}
        ${isLastVisited && isVisuallyActive ? styles.lastVisited : ''}
        ${effectiveState === 'maintenance' ? styles.maintenance : ''}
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
          <Clock size={12} /> Last visited
        </div>
      )}

      {/* Notification badge - for modules with pending items (e.g., RxAdmin) */}
      {badgeCount > 0 && isVisuallyActive && (
        <div className={styles.notificationBadge}>
          {badgeCount > 99 ? '99+' : badgeCount}
        </div>
      )}

      {/* Glow effect - only for licensed cards */}
      {isVisuallyActive && <div className={styles.cardGlow} />}

      {/* Card content */}
      <div className={styles.cardInner}>
        {/* Module icon */}
        <div className={styles.cardIconWrapper}>
          <div className={styles.cardIcon}>
            {MODULE_ICON_MAP[module.icon]
              ? React.createElement(MODULE_ICON_MAP[module.icon]!, { size: 24, strokeWidth: 1.8 })
              : <span>{getIconLetters(module.name)}</span>
            }
          </div>
          {/* Status overlay - for non-licensed states */}
          {!isVisuallyActive && stateConfig.icon && (
            <div className={styles.lockOverlay}>
              {stateConfig.icon}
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
              <Zap size={12} />
              <span>{stats.label}</span>
            </div>
          )}
        </div>

        {/* Card footer */}
        <div className={styles.cardFooter}>
          {isVisuallyActive ? (
            <div className={styles.cardAction}>
              <span>Open Module</span>
              <ArrowRight size={18} />
            </div>
          ) : (
            <div className={styles.cardUpgrade}>
              {effectiveState === 'maintenance' ? (
                <Wrench size={12} />
              ) : (
                <Sparkles size={12} />
              )}
              <span>{stateConfig.footerText}</span>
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
    prevProps.hasRoleAccess === nextProps.hasRoleAccess &&
    prevProps.badgeCount === nextProps.badgeCount &&
    prevProps.moduleState === nextProps.moduleState
  );
});

ModuleCard.displayName = 'ModuleCard';
