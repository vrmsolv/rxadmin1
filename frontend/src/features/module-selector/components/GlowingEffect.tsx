/**
 * GlowingEffect Component
 * 
 * Creates an interactive glowing border effect that follows the mouse cursor.
 * The glow intensity increases as the cursor approaches the card edges,
 * creating a modern, premium feel.
 * 
 * Features:
 * - Mouse-tracking radial gradient glow
 * - Proximity-based opacity calculation
 * - Smooth transitions
 * - Minimal re-renders
 * 
 * Performance Optimizations:
 * - React.memo to prevent unnecessary re-renders
 * - useCallback for stable event handlers
 * - Direct DOM manipulation instead of state updates for position
 * - Proper cleanup of event listeners
 * 
 * @module components/GlowingEffect
 */

import React, { useRef, useCallback, memo } from 'react';

/**
 * GlowingEffect Component Props
 */
interface GlowingEffectProps {
  /** How far the glow spreads in pixels */
  spread?: number;
  
  /** Whether to show the glow effect */
  glow?: boolean;
  
  /** Distance from edge at which the effect becomes visible */
  proximity?: number;
}

/**
 * Default props
 */
const DEFAULT_SPREAD = 60;
const DEFAULT_PROXIMITY = 80;

/**
 * GlowingEffect Component
 * 
 * Renders an overlay that creates a glowing effect following the mouse cursor.
 * The effect is only visible when the cursor is near the edges of the container.
 * 
 * @param {GlowingEffectProps} props - Component props
 * @returns {JSX.Element | null} Rendered component or null if glow is disabled
 * 
 * @example
 * ```tsx
 * <div className="card">
 *   <GlowingEffect spread={60} glow={true} proximity={80} />
 *   <div className="card-content">Content here</div>
 * </div>
 * ```
 */
const GlowingEffectComponent: React.FC<GlowingEffectProps> = ({
  spread = DEFAULT_SPREAD,
  glow = true,
  proximity = DEFAULT_PROXIMITY,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  /**
   * Handle mouse movement to update glow position and opacity
   * 
   * Uses direct DOM manipulation instead of state updates for better performance.
   * State updates would cause re-renders on every mouse move, which is expensive.
   * 
   * @param {MouseEvent} e - Mouse event
   */
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!containerRef.current || !glowRef.current) return;

      const rect = containerRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Calculate distance from cursor to nearest edge
      const distanceToEdge = Math.min(x, y, rect.width - x, rect.height - y);

      // Calculate opacity based on proximity to edges
      const opacity = distanceToEdge < proximity 
        ? 1 - distanceToEdge / proximity 
        : 0;

      // Update glow element directly (no re-render)
      const glowElement = glowRef.current;
      glowElement.style.left = `${x - spread}px`;
      glowElement.style.top = `${y - spread}px`;
      glowElement.style.opacity = String(opacity);
    },
    [spread, proximity]
  );

  /**
   * Reset glow when mouse leaves container
   */
  const handleMouseLeave = useCallback(() => {
    if (!glowRef.current) return;
    glowRef.current.style.opacity = '0';
  }, []);

  /**
   * Attach event listeners on mount, cleanup on unmount
   */
  React.useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    element.addEventListener('mousemove', handleMouseMove);
    element.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      element.removeEventListener('mousemove', handleMouseMove);
      element.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [handleMouseMove, handleMouseLeave]);

  // Don't render if glow is disabled
  if (!glow) return null;

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: 'inherit',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
      aria-hidden="true"
    >
      <div
        ref={glowRef}
        style={{
          position: 'absolute',
          width: `${spread * 2}px`,
          height: `${spread * 2}px`,
          background: 'radial-gradient(circle, rgba(78, 205, 196, 0.4) 0%, transparent 70%)',
          opacity: 0,
          transition: 'opacity 0.2s ease',
          pointerEvents: 'none',
          willChange: 'transform, opacity',
        }}
      />
    </div>
  );
};

/**
 * Memoized GlowingEffect Component
 * 
 * Prevents re-renders when props haven't changed.
 * This is especially important since parent cards may re-render frequently.
 */
export const GlowingEffect = memo(GlowingEffectComponent);

// Display name for React DevTools
GlowingEffect.displayName = 'GlowingEffect';