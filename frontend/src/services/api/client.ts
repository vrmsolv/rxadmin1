/**
 * API Client
 * ==========
 * Centralized HTTP client with proper error handling and type safety
 * 
 * Location: src/services/api/client.ts
 * 
 * TEAM NOTES:
 * -----------
 * - This is the ONLY file that directly calls fetch()
 * - All other services (auth, MFA, archive) use this client
 * - Handles 401 errors globally via event system
 * - Automatically adds auth headers when needed
 * - All requests go through /api base URL from .env
 * 
 * ARCHITECTURE:
 * -------------
 * ApiClient (static class)
 *   ├── getHeaders()         → Builds headers with JWT token
 *   ├── handleUnauthorized() → Emits event for AuthContext
 *   ├── handleResponse()     → Parses response & normalizes format
 *   ├── request()            → Base method (all others use this)
 *   ├── get()                → GET requests
 *   ├── post()               → POST requests
 *   ├── put()                → PUT requests
 *   └── delete()             → DELETE requests
 * 
 * Benefits: Consistent error handling, automatic auth, cleaner code
 */

// ===========================
// Configuration
// ===========================

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

if (!API_BASE_URL) {
  throw new Error(
    'CRITICAL: VITE_API_BASE_URL is not defined in environment variables.\n' +
    'Please check your .env file and ensure it contains:\n' +
    'VITE_API_BASE_URL=http://your-api-url.com/api'
  );
}

// ===========================
// Type Definitions
// ===========================

/**
 * Standardized API response format
 * All endpoints should return this structure
 * 
 * @template T - Type of data payload
 * 
 * @example
 * // Success response
 * { success: true, data: { user: {...} } }
 * 
 * @example
 * // Error response
 * { success: false, error: "Invalid credentials" }
 * 
 * @example
 * // MFA required response
 * { success: false, mfa_required: true, next: "/mfa/verify" }
 */
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  token?: string;
  mfa_required?: boolean;
  next?: string;
  found?: boolean;
  [key: string]: any; 
}

/**
 * User data structure returned from /me endpoint
 */
export interface User {
  email: string;
  client_id: string;
  role: 'admin' | 'director' | 'manager' | 'technician';
  facility_id?: string;
  manager_facilities?: string[];
  assigned_technician?: string;
}

// ===========================
// API Client
// ===========================

/**
 * ApiClient - Centralized HTTP client
 * 
 * KEY FEATURES:
 * - Automatic JWT token injection
 * - Global 401 handling via CustomEvent
 * - Consistent error responses
 * - Request/response logging (helps debugging)
 * - Prevents duplicate 401 events
 * 
 * USAGE:
 * ```typescript
 * // In any service file:
 * import { ApiClient } from './client';
 * 
 * // Make authenticated request:
 * const response = await ApiClient.get<User>('/user_info');
 * 
 * // Make unauthenticated request (login):
 * const response = await ApiClient.post('/login', { email, password }, false);
 * ```
 */
export class ApiClient {
  /**
   * Singleton flag to prevent multiple 401 events
   * 
   * WHY: When multiple requests return 401 simultaneously (e.g., page load
   * with 5 API calls), we only want ONE logout event, not five.
   */
  private static isHandling401 = false;

  /**
   * Build request headers with optional JWT authentication
   * 
   * @param includeAuth - Whether to include Authorization header
   * @returns Headers object for fetch request
   * 
   * TEAM NOTE: Token is stored in localStorage by AuthContext after login
   */
  private static getHeaders(includeAuth = true): HeadersInit {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    if (includeAuth) {
      const token = localStorage.getItem('token');
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
        console.log('[ApiClient] ✓ Auth header added');
      } else {
        console.log('[ApiClient] ⚠ No token found - unauthenticated request');
      }
    }

    return headers;
  }

  /**
   * Handle 401 Unauthorized responses
   * 
   * ARCHITECTURE DECISION:
   * ----------------------
   * We use CustomEvent instead of direct logout because:
   * 1. Separates HTTP layer from auth layer (clean architecture)
   * 2. AuthContext owns all auth state - it should handle logout
   * 3. Makes testing easier (can mock event listeners)
   * 4. Industry standard pattern (event-driven architecture)
   * 
   * FLOW:
   * -----
   * ApiClient detects 401 → Emits 'auth:unauthorized' event
   * → AuthContext listener catches it → Calls logout() → Redirects to login
   * 
   * TEAM NOTE: The event listener is set up in AuthContext.tsx
   */
  private static handleUnauthorized(): void {
    // Prevent duplicate events when multiple requests fail simultaneously
    if (this.isHandling401) {
      console.log('[ApiClient] ⏭ 401 already being handled, skipping duplicate');
      return;
    }

    this.isHandling401 = true;
    console.warn('[ApiClient] 🔒 401 Unauthorized - Session expired');
    console.log('[ApiClient] 📢 Emitting auth:unauthorized event for AuthContext');
    
    // Emit event for AuthContext to handle
    window.dispatchEvent(
      new CustomEvent('auth:unauthorized', {
        detail: { 
          timestamp: new Date().toISOString(),
          source: 'ApiClient'
        }
      })
    );

    // Reset flag after 1 second to allow new 401s if user tries again
    setTimeout(() => {
      this.isHandling401 = false;
      console.log('[ApiClient] ♻ 401 handling flag reset');
    }, 1000);
  }

  /**
   * Handle and normalize API responses
   * 
   * RESPONSIBILITIES:
   * -----------------
   * 1. Detect 401 and trigger global logout
   * 2. Parse JSON response body
   * 3. Convert all responses to ApiResponse<T> format
   * 4. Extract error messages from various formats
   * 5. Log all responses for debugging
   * 
   * @param response - Raw fetch Response object
   * @returns Normalized ApiResponse
   */
  private static async handleResponse<T>(response: Response): Promise<ApiResponse<T>> {
    const url = response.url;
    const status = response.status;
    
    console.log(`[ApiClient] 📥 Response:`, { url, status });

    try {
      // Handle 401 globally (session expired)
      if (status === 401) {
        console.error(`[ApiClient] ❌ 401 from ${url}`);
        this.handleUnauthorized();
        return {
          success: false,
          error: 'Your session has expired. Please log in again.',
        };
      }

      // Parse response body (handles empty responses gracefully)
      const data = await response.json().catch(() => {
        console.warn('[ApiClient] ⚠ Failed to parse JSON, using empty object');
        return {};
      });

      // Handle non-OK responses (4xx, 5xx)
      if (!response.ok) {
        const errorMsg = data?.error || data?.message || `Request failed with status ${status}`;
        console.error(`[ApiClient] ❌ Request failed:`, { url, status, error: errorMsg });
        return {
          success: false,
          error: errorMsg,
          ...data, // Preserve other fields (mfa_required, next, etc.)
        };
      }

      // Success response
      console.log(`[ApiClient] ✅ Request successful:`, { url, status });
      return {
        success: true,
        ...data,
      };
    } catch (error) {
      console.error('[ApiClient] 💥 Unexpected error in handleResponse:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'An unexpected error occurred',
      };
    }
  }

  /**
   * Generic request method
   * 
   * ALL HTTP methods (get, post, put, delete) use this internally
   * 
   * @param endpoint - API endpoint (e.g., '/login', '/user_info')
   * @param options - Fetch options (method, body, etc.)
   * @param includeAuth - Whether to include Authorization header
   * @returns Normalized ApiResponse
   * 
   * TEAM NOTE: You typically won't call this directly - use get/post/put/delete instead
   */
  static async request<T>(
    endpoint: string,
    options: RequestInit = {},
    includeAuth = true
  ): Promise<ApiResponse<T>> {
    const url = `${API_BASE_URL}${endpoint}`;
    
    console.log(`[ApiClient] 📤 Request:`, { 
      url, 
      method: options.method || 'GET',
      authenticated: includeAuth 
    });

    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          ...this.getHeaders(includeAuth),
          ...options.headers,
        },
        credentials: 'include', // Send cookies for session management
      });

      return this.handleResponse<T>(response);
    } catch (error) {
      // Network errors (no internet, CORS issues, DNS failures, etc.)
      console.error('[ApiClient] 🌐 Network error:', error);
      return {
        success: false,
        error: error instanceof Error 
          ? error.message 
          : 'Network error. Please check your connection.',
      };
    }
  }

  /**
   * GET request
   * 
   * @example
   * const response = await ApiClient.get<User>('/user_info');
   * if (response.success) {
   *   console.log(response.data); // User object
   * }
   */
  static async get<T>(endpoint: string, includeAuth = true): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { method: 'GET' }, includeAuth);
  }

  /**
   * POST request
   * 
   * @example
   * const response = await ApiClient.post('/login', { email, password }, false);
   * if (response.success) {
   *   localStorage.setItem('token', response.token);
   * }
   */
  static async post<T>(
    endpoint: string,
    body?: unknown,
    includeAuth = true
  ): Promise<ApiResponse<T>> {
    return this.request<T>(
      endpoint,
      {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      },
      includeAuth
    );
  }

  /**
   * PUT request
   * 
   * @example
   * const response = await ApiClient.put('/users/123', { role: 'admin' });
   */
  static async put<T>(
    endpoint: string,
    body?: unknown,
    includeAuth = true
  ): Promise<ApiResponse<T>> {
    return this.request<T>(
      endpoint,
      {
        method: 'PUT',
        body: body ? JSON.stringify(body) : undefined,
      },
      includeAuth
    );
  }

  /**
   * DELETE request
   * 
   * @example
   * const response = await ApiClient.delete('/sessions/current');
   */
  static async delete<T>(endpoint: string, includeAuth = true): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { method: 'DELETE' }, includeAuth);
  }
}