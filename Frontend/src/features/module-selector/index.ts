/**
 * Module Selector Feature - Barrel Exports
 * 
 * Centralized exports for the module selector feature.
 * Provides clean import paths for consumers.
 * 
 * ============================================================================
 * WHAT IS A BARREL EXPORT?
 * ============================================================================
 * A barrel is a single file that re-exports multiple exports from other files.
 * This pattern improves code organization and import cleanliness.
 * 
 * WITHOUT BARREL (messy):
 * ```ts
 * import { ModuleLanding } from './features/module-selector/pages/ModuleLanding';
 * import { ModuleCard } from './features/module-selector/components/ModuleCard';
 * import { useModules } from './features/module-selector/hooks/useModules';
 * ```
 * 
 * WITH BARREL (clean):
 * ```ts
 * import { ModuleLanding, ModuleCard, useModules } 
 *   from './features/module-selector';
 * ```
 * 
 * ============================================================================
 * BENEFITS
 * ============================================================================
 * ✅ Cleaner imports throughout the codebase
 * ✅ Single source for feature exports
 * ✅ Easier refactoring (change internal paths without breaking imports)
 * ✅ Better IDE autocomplete
 * ✅ Encapsulation (only expose what's needed)
 * ✅ Standard pattern in large React applications
 * 
 * ============================================================================
 * USAGE EXAMPLES
 * ============================================================================
 * 
 * Import everything you need in one statement:
 * ```ts
 * import { 
 *   ModuleLanding,     // Page component
 *   ModuleCard,        // Card component
 *   ModuleGrid,        // Grid container
 *   useModules,        // Data hook
 *   moduleService,     // API service
 *   type Module        // TypeScript type
 * } from '@/features/module-selector';
 * ```
 * 
 * In router configuration:
 * ```ts
 * import { ModuleLanding } from '@/features/module-selector';
 * 
 * <Route path="/modules" element={<ModuleLanding />} />
 * ```
 * 
 * In header component (module switcher):
 * ```ts
 * import { ModuleCard, useModules } from '@/features/module-selector';
 * 
 * const Header = () => {
 *   const { modules } = useModules();
 *   return modules.map(m => <ModuleCard module={m} />);
 * };
 * ```
 * 
 * ============================================================================
 * V2 CHANGES 
 * ============================================================================
 * // ✅ NEW (use this)
 * import { useAuth } from '@/features/auth/context/AuthContext';
 * const { user } = useAuth();
 * const userEmail = user?.email;
 * ```
 * 
 * ============================================================================
 * FOR NEW TEAM MEMBERS
 * ============================================================================
 * 
 * Q: Where do I find user information?
 * A: Use AuthContext (useAuth hook), NOT from this module
 * 
 * Q: Can I add new exports here?
 * A: Yes! Export any components, hooks, or types that should be public
 * 
 * Q: What shouldn't I export?
 * A: Internal utilities, private helpers, implementation details
 * 
 * Q: Do I need to update this when adding new components?
 * A: Yes, if the component should be usable outside this feature
 * 
 * ============================================================================
 * MAINTENANCE GUIDELINES
 * ============================================================================
 * 
 * When adding new files:
 * 1. Create the file in appropriate directory (components/, hooks/, etc.)
 * 2. Add export here if it should be public
 * 3. Group exports by category (Pages, Components, Hooks, etc.)
 * 4. Add JSDoc comment explaining what it is
 * 
 * When removing files:
 * 1. Remove export from here
 * 2. Add migration note if it was widely used
 * 3. Update any consuming code
 * 
 * Keep organized:
 * - Group related exports together
 * - Maintain alphabetical order within groups
 * - Add section comments for clarity
 * 
 * @module module-selector
 */

// ============================================================================
// PAGE COMPONENTS
// ============================================================================

/**
 * ModuleLanding Page
 * 
 * Main landing page where users select which module to enter.
 * Displays grid of available modules based on client subscription.
 * 
 * Route: /modules
 * 
 * Features:
 * - Animated text flip with module names
 * - Interactive module cards
 * - User info display (from AuthContext)
 * - Logout functionality
 * 
 * Usage:
 * ```tsx
 * <Route path="/modules" element={<ModuleLanding />} />
 * ```
 */
export { default as ModuleLanding } from './pages/ModuleLanding';

// ============================================================================
// UI COMPONENTS
// ============================================================================

/**
 * TextFlip Component
 * 
 * Animated text component that cycles through words with flip animation.
 * Used in ModuleLanding title to show module names.
 * 
 * Props:
 * - staticText: Text that doesn't change (e.g., "Welcome to ")
 * - words: Array of words to cycle through
 * - interval: Time between word changes (ms)
 * 
 * Usage:
 * ```tsx
 * <TextFlip 
 *   staticText="Welcome to "
 *   words={['RxAsset', 'RxPlan', 'RxOrder']}
 *   interval={2000}
 * />
 * ```
 */
export { TextFlip } from './components/TextFlip';

/**
 * GlowingEffect Component
 * 
 * Visual effect that creates glowing border on hover.
 * Applied to ModuleCard for premium feel.
 * 
 * Props:
 * - spread: How far the glow extends
 * - glow: Whether glow is enabled
 * - proximity: Distance threshold for effect
 * 
 * Usage:
 * ```tsx
 * <div className="card">
 *   <GlowingEffect spread={60} glow={true} proximity={80} />
 *   // Card content here
 * </div>
 * ```
 */
export { GlowingEffect } from './components/GlowingEffect';

/**
 * ModuleCard Component
 * 
 * Individual module card with hover effects and click handling.
 * Displays module icon, name, description, and arrow indicator.
 * 
 * IMPORTANT: This component is designed to be reusable!
 * Use it anywhere you need to display a module:
 * - ModuleLanding page (in grid)
 * - Header module switcher (in dropdown)
 * - Dashboard quick access (horizontal row)
 * - Favorites section (list view)
 * 
 * Props:
 * - module: Module data object
 * - onClick: Function called when card is clicked
 * - disabled: Optional disabled state
 * 
 * Usage:
 * ```tsx
 * <ModuleCard 
 *   module={rxAssetModule}
 *   onClick={handleModuleClick}
 *   disabled={!rxAssetModule.hasAccess}
 * />
 * ```
 */
export { ModuleCard } from './components/ModuleCard';

/**
 * ModuleGrid Component
 * 
 * Grid container for module cards with loading/error/empty states.
 * Handles responsive layout and provides feedback during data fetching.
 * 
 * States handled:
 * - Loading: Shows skeleton placeholders
 * - Error: Shows error message with retry button
 * - Empty: Shows "no modules" message
 * - Success: Renders module cards in responsive grid
 * 
 * Props:
 * - modules: Array of modules to display
 * - onModuleClick: Callback when a module is clicked
 * - isLoading: Loading state
 * - error: Error message if any
 * - onRetry: Optional retry callback
 * 
 * Usage:
 * ```tsx
 * <ModuleGrid 
 *   modules={modules}
 *   onModuleClick={handleClick}
 *   isLoading={loading}
 *   error={error}
 *   onRetry={refetch}
 * />
 * ```
 */
export { ModuleGrid } from './components/ModuleGrid';

// ============================================================================
// CUSTOM HOOKS
// ============================================================================

/**
 * useModules Hook
 * 
 * Custom hook for managing module data fetching and state.
 * 
 * Features:
 * - Automatic data fetching on mount
 * - Loading and error state management
 * - Memoized return values to prevent unnecessary re-renders
 * - Cleanup on unmount
 * - Refetch functionality for retry
 * 
 * Returns:
 * - modules: Array of available modules
 * - isLoading: Boolean loading state
 * - error: String error message (null if no error)
 * - refetch: Function to reload modules
 * - moduleNames: Array of module names (for TextFlip)
 * 
 * Usage:
 * ```tsx
 * const { modules, isLoading, error, refetch } = useModules();
 * 
 * if (isLoading) return <LoadingSpinner />;
 * if (error) return <ErrorMessage message={error} onRetry={refetch} />;
 * 
 * return <ModuleGrid modules={modules} />;
 * ```
 */
export { useModules } from './hooks/useModules';

// ============================================================================
// SERVICES
// ============================================================================

/**
 * moduleService
 * 
 * Service layer for module-related API operations.
 * Singleton instance for consistent state.
 * 
 * Methods:
 * - getAvailableModules(): Fetch all accessible modules
 * - checkModuleAccess(moduleId): Check access to specific module
 * - getModuleById(moduleId): Get single module details
 * - getModulesWithFallback(): Get modules with automatic fallback
 * 
 * Configuration:
 * - USE_API flag: Controls API vs static data
 * - false = Development (static data)
 * - true = Production (real API)
 * 
 * Usage:
 * ```ts
 * import { moduleService } from '@/features/module-selector';
 * 
 * // Fetch modules
 * const modules = await moduleService.getAvailableModules();
 * 
 * // Check access
 * const access = await moduleService.checkModuleAccess('rxasset');
 * if (access.hasAccess) {
 *   navigate('/rxasset/dashboard');
 * }
 * ```
 */
export { moduleService } from './services/moduleService';

// ============================================================================
// TYPESCRIPT TYPES
// ============================================================================

/**
 * Type Exports
 * 
 * Export all TypeScript types and interfaces for external use.
 * These provide type safety when working with module data.
 * 
 * Key Types:
 * - Module: Core module data structure
 * - ModuleStatus: Enum of possible module states
 * - ModuleIconType: Supported icon identifiers
 * - ModuleAccessResponse: API response for access checks
 * 
 * Usage:
 * ```ts
 * import type { Module, ModuleStatus } from '@/features/module-selector';
 * 
 * const module: Module = {
 *   id: 'rxasset',
 *   name: 'RxAsset',
 *   status: 'active' as ModuleStatus,
 *   // ... other properties
 * };
 * ```
 */
export type {
  Module,
  ModuleStatus,
  ModuleIconType,
  ModuleMetadata,
  ModuleAccessResponse,
  ModuleGridProps,
  ModuleCardProps,
  ModuleLandingState,
  UserInfo,
} from './types/module.types';

/**
 * ============================================================================
 * FUTURE ADDITIONS
 * ============================================================================
 * 
 * When adding new exports, follow this pattern:
 * 
 * 1. Add to appropriate section (Components, Hooks, Services, etc.)
 * 2. Add JSDoc comment explaining:
 *    - What it does
 *    - When to use it
 *    - Example usage
 * 3. Keep alphabetical within sections
 * 
 * Example for new hook:
 * ```ts
 * // ============================================================================
 * // CUSTOM HOOKS
 * // ============================================================================
 * 
 * // ... existing hooks ...
 * 
 * /**
 *  * useModuleFavorites Hook
 *  * 
 *  * Manages user's favorite modules with persistence.
 *  * 
 *  * Usage:
 *  * ```tsx
 *  * const { favorites, toggleFavorite } = useModuleFavorites();
 *  * ```
 *  *\/
 * export { useModuleFavorites } from './hooks/useModuleFavorites';
 * ```
 * 
 * ============================================================================
 */