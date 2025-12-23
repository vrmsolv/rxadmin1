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
 * FEATURES:
 * ---------
 * - FormData support (file uploads)
 * - Request timeout (30s default, 120s for uploads)
 * - Retry logic (3 attempts, exponential backoff, network + 5xx only)
 * - AbortController support (cancellable requests)
 * - Specific error messages for 401/403/404
 * 
 * ARCHITECTURE:
 * -------------
 * ApiClient (static class)
 *   ├── getHeaders()         → Builds headers with JWT token
 *   ├── handleUnauthorized() → Emits event for AuthContext
 *   ├── getErrorMessage()    → Returns user-friendly error messages
 *   ├── isRetryable()        → Checks if request should be retried
 *   ├── sleep()              → Utility for retry backoff
 *   ├── fetchWithTimeout()   → Fetch with timeout support
 *   ├── handleResponse()     → Parses response & normalizes format
 *   ├── request()            → Base method (all others use this)
 *   ├── get()                → GET requests
 *   ├── post()               → POST requests
 *   ├── put()                → PUT requests
 *   └── delete()             → DELETE requests
 * 
 * PARAMETER ORDER (consistent across all methods):
 * ------------------------------------------------
 * - request(endpoint, includeAuth, options, method, body)
 * - get(endpoint, includeAuth, options)
 * - delete(endpoint, includeAuth, options)
 * - post(endpoint, body, includeAuth, options)
 * - put(endpoint, body, includeAuth, options)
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
// Constants
// ===========================

/** Default timeout for standard requests (30 seconds) */
const DEFAULT_TIMEOUT_MS = 30000;

/** Extended timeout for file uploads (120 seconds) */
const UPLOAD_TIMEOUT_MS = 120000;

/** Maximum retry attempts for failed requests */
const MAX_RETRIES = 3;

/** Base delay for exponential backoff (1 second) */
const RETRY_BASE_DELAY_MS = 1000;

/** HTTP status codes that should trigger retry */
const RETRYABLE_STATUS_CODES = [500, 502, 503, 504];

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

/**
 * Request options for advanced configuration
 * 
 * @example
 * // Custom timeout
 * { timeout: 60000 }
 * 
 * @example
 * // Cancellable request
 * { signal: abortController.signal }
 * 
 * @example
 * // Skip retry
 * { noRetry: true }
 */
export interface RequestOptions {
  /** Custom timeout in milliseconds (default: 30000, uploads: 120000) */
  timeout?: number;
  /** Disable retry logic for this request */
  noRetry?: boolean;
  /** AbortController signal for request cancellation */
  signal?: AbortSignal;
  /** Additional headers */
  headers?: Record<string, string>;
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
 * - FormData support for file uploads
 * - Request timeout with configurable duration
 * - Retry logic with exponential backoff
 * - AbortController support for cancellation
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
 * 
 * // Upload file with FormData:
 * const formData = new FormData();
 * formData.append('file', file);
 * const response = await ApiClient.post('/upload', formData);
 * 
 * // Cancel a request:
 * const controller = new AbortController();
 * const response = await ApiClient.get('/data', true, { signal: controller.signal });
 * controller.abort(); // Cancel if needed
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
   * @param isFormData - Whether request body is FormData (skip Content-Type)
   * @returns Headers object for fetch request
   * 
   * TEAM NOTE: Token is stored in localStorage by AuthContext after login
   * NOTE: For FormData, browser automatically sets Content-Type with boundary
   */
  private static getHeaders(includeAuth: boolean, isFormData: boolean): HeadersInit {
    const headers: HeadersInit = {
      Accept: 'application/json',
    };

    // Don't set Content-Type for FormData - browser sets it with boundary
    if (!isFormData) {
      headers['Content-Type'] = 'application/json';
    }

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
   * Get specific error message based on HTTP status code
   * 
   * @param status - HTTP status code
   * @param fallback - Fallback message from response body
   * @returns User-friendly error message
   */
  private static getErrorMessage(status: number, fallback?: string): string {
    switch (status) {
      case 400:
        return fallback || 'Invalid request. Please check your input.';
      case 401:
        return 'Your session has expired. Please log in again.';
      case 403:
        return fallback || 'You do not have permission to perform this action.';
      case 404:
        return fallback || 'The requested resource was not found.';
      case 408:
        return 'Request timed out. Please try again.';
      case 429:
        return 'Too many requests. Please wait a moment and try again.';
      case 500:
        return fallback || 'Server error. Please try again later.';
      case 502:
        return 'Server is temporarily unavailable. Please try again.';
      case 503:
        return 'Service is temporarily unavailable. Please try again later.';
      case 504:
        return 'Server took too long to respond. Please try again.';
      default:
        return fallback || `Request failed with status ${status}`;
    }
  }

  /**
   * Check if an error is retryable
   * 
   * @param error - Error object or HTTP status
   * @param status - HTTP status code (if available)
   * @returns Whether the request should be retried
   */
  private static isRetryable(error: unknown, status?: number): boolean {
    // Retry on network errors (fetch throws on network failure)
    if (error instanceof TypeError && error.message.includes('fetch')) {
      return true;
    }

    // Retry on specific 5xx status codes
    if (status && RETRYABLE_STATUS_CODES.includes(status)) {
      return true;
    }

    // Don't retry on abort
    if (error instanceof DOMException && error.name === 'AbortError') {
      return false;
    }

    return false;
  }

  /**
   * Sleep utility for retry backoff
   * 
   * @param ms - Milliseconds to wait
   */
  private static sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Execute fetch with timeout
   * 
   * @param url - Full URL to fetch
   * @param fetchOptions - Fetch options
   * @param timeoutMs - Timeout in milliseconds
   * @param externalSignal - External AbortSignal for user cancellation
   * @returns Fetch response or throws on timeout/abort
   */
  private static async fetchWithTimeout(
    url: string,
    fetchOptions: RequestInit,
    timeoutMs: number,
    externalSignal?: AbortSignal
  ): Promise<Response> {
    // Create abort controller for timeout
    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

    // Track if aborted by timeout vs external signal
    let abortedByTimeout = false;

    timeoutController.signal.addEventListener('abort', () => {
      abortedByTimeout = true;
    });

    // Listen to external signal if provided
    if (externalSignal) {
      externalSignal.addEventListener('abort', () => {
        timeoutController.abort();
      });
      // Check if already aborted
      if (externalSignal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Request was cancelled.', 'AbortError');
      }
    }

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        signal: timeoutController.signal,
      });
      return response;
    } catch (error) {
      // Differentiate timeout from user cancellation
      if (error instanceof DOMException && error.name === 'AbortError') {
        if (abortedByTimeout && !externalSignal?.aborted) {
          throw new DOMException('Request timed out.', 'TimeoutError');
        }
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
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
          error: this.getErrorMessage(401),
        };
      }

      // Parse response body (handles empty responses gracefully)
      const data = await response.json().catch(() => {
        console.warn('[ApiClient] ⚠ Failed to parse JSON, using empty object');
        return {};
      });

      // Handle non-OK responses (4xx, 5xx)
      if (!response.ok) {
        const errorMsg = this.getErrorMessage(status, data?.error || data?.message);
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
   * Generic request method with retry logic
   * 
   * ALL HTTP methods (get, post, put, delete) use this internally
   * 
   * @param endpoint - API endpoint (e.g., '/login', '/user_info')
   * @param includeAuth - Whether to include Authorization header
   * @param options - Request options (timeout, signal, noRetry, headers)
   * @param method - HTTP method
   * @param body - Request body (object for JSON, FormData for uploads)
   * @returns Normalized ApiResponse
   * 
   * TEAM NOTE: You typically won't call this directly - use get/post/put/delete instead
   */
  private static async request<T>(
    endpoint: string,
    includeAuth: boolean,
    options: RequestOptions,
    method: string,
    body?: unknown | FormData
  ): Promise<ApiResponse<T>> {
    const url = `${API_BASE_URL}${endpoint}`;
    const isFormData = body instanceof FormData;
    
    // Determine timeout - longer for uploads
    const timeoutMs = options.timeout ?? (isFormData ? UPLOAD_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
    
    // Prepare body - don't stringify FormData
    const requestBody = isFormData 
      ? body as FormData
      : (body ? JSON.stringify(body) : undefined);

    const fetchOptions: RequestInit = {
      method,
      headers: {
        ...this.getHeaders(includeAuth, isFormData),
        ...(options.headers || {}),
      },
      body: requestBody,
      credentials: 'include', // Send cookies for session management
    };

    console.log(`[ApiClient] 📤 Request:`, { 
      url, 
      method,
      authenticated: includeAuth,
      isFormData,
      timeout: timeoutMs,
      hasAbortSignal: !!options.signal,
    });

    // Retry loop
    const maxAttempts = options.noRetry ? 1 : MAX_RETRIES;
    let lastError: unknown;
    let lastStatus: number | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        // Check if already aborted before attempting
        if (options.signal?.aborted) {
          return {
            success: false,
            error: 'Request was cancelled.',
          };
        }

        const response = await this.fetchWithTimeout(
          url, 
          fetchOptions, 
          timeoutMs, 
          options.signal
        );

        lastStatus = response.status;

        // Check if should retry on this status
        if (attempt < maxAttempts && this.isRetryable(null, response.status)) {
          const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          console.warn(`[ApiClient] 🔄 Retry ${attempt}/${maxAttempts} after ${delay}ms (status: ${response.status})`);
          await this.sleep(delay);
          continue;
        }

        return this.handleResponse<T>(response);

      } catch (error) {
        lastError = error;

        // Handle timeout
        if (error instanceof DOMException && error.name === 'TimeoutError') {
          console.error('[ApiClient] ⏱ Request timed out');
          return {
            success: false,
            error: this.getErrorMessage(408),
          };
        }

        // Handle user cancellation
        if (error instanceof DOMException && error.name === 'AbortError') {
          console.log('[ApiClient] ⏹ Request cancelled by user');
          return {
            success: false,
            error: 'Request was cancelled.',
          };
        }

        // Check if should retry
        if (attempt < maxAttempts && this.isRetryable(error, lastStatus)) {
          const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          console.warn(`[ApiClient] 🔄 Retry ${attempt}/${maxAttempts} after ${delay}ms (network error)`);
          await this.sleep(delay);
          continue;
        }

        // Final attempt failed
        console.error('[ApiClient] 🌐 Network error:', error);
        return {
          success: false,
          error: error instanceof Error 
            ? error.message 
            : 'Network error. Please check your connection.',
        };
      }
    }

    // Should not reach here, but safety return
    console.error('[ApiClient] 💥 All retry attempts exhausted');
    return {
      success: false,
      error: 'Request failed after multiple attempts. Please try again.',
    };
  }

  // ===========================
  // Public API Methods
  // ===========================

  /**
   * GET request
   * 
   * @param endpoint - API endpoint
   * @param includeAuth - Include authorization header (default: true)
   * @param options - Additional request options (timeout, signal, etc.)
   * 
   * @example
   * // Basic usage
   * const response = await ApiClient.get<User>('/user_info');
   * if (response.success) {
   *   console.log(response.data);
   * }
   * 
   * @example
   * // With cancellation
   * const controller = new AbortController();
   * const response = await ApiClient.get('/data', true, { signal: controller.signal });
   * controller.abort(); // Cancel if needed
   */
  static async get<T>(
    endpoint: string, 
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'GET');
  }

  /**
   * POST request
   * 
   * @param endpoint - API endpoint
   * @param body - Request body (object for JSON, FormData for uploads)
   * @param includeAuth - Include authorization header (default: true)
   * @param options - Additional request options (timeout, signal, etc.)
   * 
   * @example
   * // JSON request
   * const response = await ApiClient.post('/login', { email, password }, false);
   * 
   * @example
   * // FormData upload
   * const formData = new FormData();
   * formData.append('file', file);
   * const response = await ApiClient.post('/upload', formData);
   */
  static async post<T>(
    endpoint: string,
    body?: unknown | FormData,
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'POST', body);
  }

  /**
   * PUT request
   * 
   * @param endpoint - API endpoint
   * @param body - Request body (object for JSON, FormData for uploads)
   * @param includeAuth - Include authorization header (default: true)
   * @param options - Additional request options (timeout, signal, etc.)
   * 
   * @example
   * const response = await ApiClient.put('/users/123', { role: 'admin' });
   */
  static async put<T>(
    endpoint: string,
    body?: unknown | FormData,
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'PUT', body);
  }

  /**
   * DELETE request
   * 
   * @param endpoint - API endpoint
   * @param includeAuth - Include authorization header (default: true)
   * @param options - Additional request options (timeout, signal, etc.)
   * 
   * @example
   * const response = await ApiClient.delete('/sessions/current');
   */
  static async delete<T>(
    endpoint: string, 
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'DELETE');
  }
}