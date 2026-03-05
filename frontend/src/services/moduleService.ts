/**
 * Module Service
 * 
 * Service layer for module metadata (names, colors, routes, icons).
 * Static data stored on frontend to save bandwidth.
 * 
 * ============================================================================
 * ARCHITECTURE: FRONTEND vs BACKEND
 * ============================================================================
 * 
 * | Source     | Data                                    | Why              |
 * |------------|-----------------------------------------|------------------|
 * | Frontend   | color, icon, description, route, order  | Static, save $   |
 * | Backend    | licensed (true/false)                   | Dynamic per-user |
 * 
 * ============================================================================
 * MODULE COLOR PALETTE
 * ============================================================================
 * 
 * | Module       | Color     | Hex       |
 * |--------------|-----------|-----------|
 * | RxAsset      | Sky Blue  | #22aff5   | (PRIMARY)
 * | RxAdmin      | Purple    | #7c3aed   |
 * | RxCatalog    | Emerald   | #059669   |
 * | RxPlan       | Teal      | #0d9488   |
 * | RxSimulate   | Slate     | #475569   |
 * | RxOrder      | Orange    | #ea580c   |
 * | RxDetect     | Rose      | #e11d48   |
 * | RxUse        | Amber     | #d97706   |
 * | RxIntegrate  | Indigo    | #4f46e5   |
 * 
 * @module services/moduleService
 */

import type { Module } from '../types/module.types';

/**
 * Module Service Class
 * 
 * Provides static module metadata for UI display.
 * Access control (license) is handled by LicenseContext.
 */
class ModuleService {
  /**
   * Get all module metadata
   */
  async getAvailableModules(): Promise<Module[]> {
    return this.getModuleMetadata();
  }

  /**
   * Alias for getAvailableModules
   */
  async getModulesWithFallback(): Promise<Module[]> {
    return this.getAvailableModules();
  }

  /**
   * Get a single module by ID
   */
  async getModuleById(moduleId: string): Promise<Module> {
    const modules = this.getModuleMetadata();
    const module = modules.find((m) => m.id === moduleId);
    
    if (!module) {
      throw new Error(`Module ${moduleId} not found`);
    }
    
    return module;
  }

  /**
   * Static Module Metadata
   * 
   * UI display information only. Access control via LicenseContext.
   * 
   * NOTE: requiredRole = additional check beyond license
   *       (e.g., RxAdmin needs license + admin role)
   */
  private getModuleMetadata(): Module[] {
    return [
      {
        id: 'rxasset',
        name: 'RxAsset',
        description: 'Comprehensive asset tracking and management system for medical equipment',
        route: '/rxasset/dashboard',
        icon: 'asset',
        color: '#22aff5',
        displayOrder: 1,
      },
      {
        id: 'rxadmin',
        name: 'RxAdmin',
        description: 'Administrative tools for user management, settings, and system configuration',
        route: '/admin/clientmanagement',
        icon: 'admin',
        color: '#7c3aed',
        displayOrder: 2,
        requiredRole: 'admin',
      },
      {
        id: 'rxcatalog',
        name: 'RxCatalog',
        description: 'Centralized catalog for medications, equipment, and supply management',
        route: '/rxcatalog/dashboard',
        icon: 'catalog',
        color: '#059669',
        displayOrder: 3,
      },
      {
        id: 'rxplan',
        name: 'RxPlan',
        description: 'Strategic planning and resource allocation for optimal pharmaceutical operations',
        route: '/rxplan/dashboard',
        icon: 'plan',
        color: '#0d9488',
        displayOrder: 4,
      },
      {
        id: 'rxsimulate',
        name: 'RxSimulate',
        description: 'Advanced simulation tools for workflow optimization and scenario planning',
        route: '/rxsimulate/dashboard',
        icon: 'simulate',
        color: '#475569',
        displayOrder: 5,
      },
      {
        id: 'rxorder',
        name: 'RxOrder',
        description: 'Streamlined ordering system for medications and medical supplies',
        route: '/rxorder/dashboard',
        icon: 'order',
        color: '#ea580c',
        displayOrder: 6,
      },
      {
        id: 'rxdetect',
        name: 'RxDetect',
        description: 'Intelligent detection and monitoring system for inventory anomalies',
        route: '/rxdetect/dashboard',
        icon: 'detect',
        color: '#e11d48',
        displayOrder: 7,
      },
      {
        id: 'rxuse',
        name: 'RxUse',
        description: 'Usage analytics and tracking for informed decision-making',
        route: '/rxuse/dashboard',
        icon: 'use',
        color: '#d97706',
        displayOrder: 8,
      },
      {
        id: 'rxintegrate',
        name: 'RxIntegrate',
        description: 'Seamless integration platform connecting all your healthcare systems',
        route: '/rxintegrate/dashboard',
        icon: 'integrate',
        color: '#4f46e5',
        displayOrder: 9,
      },
    ];
  }
}

/**
 * Export singleton instance
 */
export const moduleService = new ModuleService();