/**
 * TextFlip Component
 * 
 * Creates an animated text effect that cycles through different words/phrases.
 * Each word flips in with a smooth 3D rotation animation.
 * 
 * Features:
 * - Smooth 3D flip animation using Framer Motion
 * - Automatic word cycling with configurable interval
 * - Prevents vertical layout shift during transitions
 * - Gradient text effect for visual appeal
 * - Memoized for performance
 * 
 * Performance Optimizations:
 * - React.memo to prevent unnecessary re-renders
 * - Stable animation variants object
 * - CSS-based positioning to prevent layout shifts
 * 
 * @module components/TextFlip
 */

import React, { useState, useEffect, memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * TextFlip Component Props
 */
interface TextFlipProps {
  /** Static text that appears before the flipping word */
  staticText?: string;
  
  /** Array of words to cycle through */
  words: string[];
  
  /** Time between word changes in milliseconds */
  interval?: number;
  
  /** Optional CSS class name */
  className?: string;
}

/**
 * Animation variants for the flip effect
 * Extracted as constant to prevent recreation on every render
 */
const FLIP_VARIANTS = {
  enter: {
    rotateX: 90,
    opacity: 0,
  },
  center: {
    rotateX: 0,
    opacity: 1,
  },
  exit: {
    rotateX: -90,
    opacity: 0,
  },
};

/**
 * Animation transition configuration
 * Consistent timing for smooth feel
 */
const FLIP_TRANSITION = {
  duration: 0.5,
  ease: [0.4, 0, 0.2, 1] as const,
};

/**
 * Default props
 */
const DEFAULT_INTERVAL = 2500;

/**
 * TextFlip Component
 * 
 * Displays an animated text that cycles through an array of words
 * with a 3D flip animation effect.
 * 
 * @param {TextFlipProps} props - Component props
 * @returns {JSX.Element} Rendered component
 * 
 * @example
 * ```tsx
 * <TextFlip 
 *   staticText="Welcome to " 
 *   words={["RxPlan", "RxAsset", "RxSimulate"]}
 *   interval={2000}
 * />
 * ```
 */
const TextFlipComponent: React.FC<TextFlipProps> = ({
  staticText = '',
  words,
  interval = DEFAULT_INTERVAL,
  className = '',
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);

  /**
   * Cycle through words at specified interval
   * Cleanup timer on unmount or when dependencies change
   */
  useEffect(() => {
    if (words.length === 0) return;

    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % words.length);
    }, interval);

    return () => clearInterval(timer);
  }, [words.length, interval]);

  // Guard against empty words array
  if (words.length === 0) {
    return <span className={`text-flip-container ${className}`}>{staticText}</span>;
  }

  return (
    <div className={`text-flip-container ${className}`}>
      {/* Static text */}
      {staticText && <span className="text-flip-static">{staticText}</span>}
      
      {/* 
        Container with fixed dimensions to prevent layout shift.
        Position: relative for absolute positioning of animated words.
      */}
      <span
        style={{
          position: 'relative',
          display: 'inline-block',
          minWidth: '200px',
          height: '1.2em',
          verticalAlign: 'baseline',
        }}
      >
        <AnimatePresence mode="wait">
          <motion.span
            key={currentIndex}
            variants={FLIP_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            transition={FLIP_TRANSITION}
            className="text-flip-word"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              display: 'inline-block',
              background: '#41D4C5',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
              fontWeight: 400,
            }}
          >
            {words[currentIndex]}
          </motion.span>
        </AnimatePresence>
      </span>
    </div>
  );
};

/**
 * Memoized TextFlip Component
 * 
 * Prevents re-renders when props haven't changed.
 * Particularly important when used in frequently re-rendering parents.
 */
export const TextFlip = memo(TextFlipComponent);

// Display name for React DevTools
TextFlip.displayName = 'TextFlip';