/**
 * License Service Tests
 *
 * Tests for:
 * - getModuleLicenses() - Fetch all module licenses
 * - checkModuleLicense() - Check specific module license
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { licenseService } from './licenseService';
import { ApiClient } from './client';

// Mock the ApiClient module
vi.mock('./client', () => ({
  ApiClient: {
    get: vi.fn(),
  },
}));

describe('licenseService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getModuleLicenses', () => {
    it('should return license map on success (wrapped response)', async () => {
      const mockModules = {
        RxAsset: true,
        RxLabel: false,
        RxAdmin: true,
      };
      const mockResponse = {
        success: true,
        data: {
          modules: mockModules,
        },
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.getModuleLicenses();

      expect(ApiClient.get).toHaveBeenCalledWith('/modules');
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockModules);
    });

    it('should handle direct response format', async () => {
      const mockModules = {
        RxAsset: true,
        RxLabel: false,
      };
      const mockResponse = {
        success: true,
        modules: mockModules,
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.getModuleLicenses();

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockModules);
    });

    it('should return error on invalid response format', async () => {
      const mockResponse = {
        success: true,
        data: {},
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.getModuleLicenses();

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid response from server');
    });

    it('should return error on API failure', async () => {
      vi.mocked(ApiClient.get).mockRejectedValue(new Error('Network error'));

      const result = await licenseService.getModuleLicenses();

      expect(result.success).toBe(false);
      expect(result.error).toBe('Network error');
    });

    it('should handle non-Error exceptions', async () => {
      vi.mocked(ApiClient.get).mockRejectedValue('Unknown error');

      const result = await licenseService.getModuleLicenses();

      expect(result.success).toBe(false);
      expect(result.error).toBe('Failed to fetch licenses');
    });

    it('should handle empty modules object', async () => {
      const mockResponse = {
        success: true,
        modules: {},
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.getModuleLicenses();

      expect(result.success).toBe(true);
      expect(result.data).toEqual({});
    });
  });

  describe('checkModuleLicense', () => {
    it('should return true for licensed module', async () => {
      const mockResponse = {
        success: true,
        data: {
          module: 'RxAsset',
          licensed: true,
        },
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.checkModuleLicense('RxAsset');

      expect(ApiClient.get).toHaveBeenCalledWith('/modules/RxAsset');
      expect(result.success).toBe(true);
      expect(result.data).toBe(true);
    });

    it('should return false for unlicensed module', async () => {
      const mockResponse = {
        success: true,
        data: {
          module: 'RxLabel',
          licensed: false,
        },
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.checkModuleLicense('RxLabel');

      expect(result.success).toBe(true);
      expect(result.data).toBe(false);
    });

    it('should return error on invalid response', async () => {
      const mockResponse = {
        success: true,
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.checkModuleLicense('RxAsset');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid response from server');
    });

    it('should return error on API failure', async () => {
      vi.mocked(ApiClient.get).mockRejectedValue(new Error('Not found'));

      const result = await licenseService.checkModuleLicense('UnknownModule');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Not found');
    });

    it('should handle module names with special characters', async () => {
      const mockResponse = {
        success: true,
        data: {
          module: 'RxAsset-v2',
          licensed: true,
        },
      };
      vi.mocked(ApiClient.get).mockResolvedValue(mockResponse);

      const result = await licenseService.checkModuleLicense('RxAsset-v2');

      expect(ApiClient.get).toHaveBeenCalledWith('/modules/RxAsset-v2');
      expect(result.success).toBe(true);
    });
  });
});
