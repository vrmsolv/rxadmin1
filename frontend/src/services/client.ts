/**
 * API Client
 * ==========
 * Centralized HTTP client with proper error handling and type safety
 *
 * Location: src/services/client.ts
 *
 * TEAM NOTES:
 * -----------
 * - This is the ONLY file that directly calls fetch()
 * - All other services (auth, MFA, archive) use this client
 * - Handles 401 errors globally via event system
 * - All requests go through /core-api/v1 base URL from .env
 *
 * AUTHENTICATION:
 * ---------------
 * Auth is handled via HttpOnly cookies (not Authorization headers).
 * - Backend sets "token" cookie on login/MFA completion
 * - Browser automatically sends cookie with credentials: 'include'
 * - Frontend cannot read the token (XSS protection)
 * - The includeAuth parameter is deprecated but kept for API compatibility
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
 *   ├── getHeaders()         → Builds headers (Content-Type, Accept)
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
 * Note: includeAuth parameter is deprecated but kept for API compatibility.
 *
 * Benefits: Consistent error handling, automatic auth, cleaner code
 */

// ===========================
// Configuration
// ===========================

const API_BASE_URL = import.meta.env.VITE_API_URL || '/core-api/v1';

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
 * Standard API response format
 *
 * Pattern: Metadata at top level, payload in `data`
 * - success, error, message: Always at top level (metadata)
 * - data: Contains the actual response payload (typed via generic T)
 *
 * @template T - Type of data payload
 *
 * @example
 * // Success response
 * { success: true, data: { user: {...}, token: "..." } }
 *
 * @example
 * // Error response
 * { success: false, error: "Invalid credentials" }
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  error?: string;
  data?: T;
}

/**
 * User data structure returned from /me endpoint
 */
export interface User {
  email: string;
  client_id: string;
  role: string; // Role from database - not hardcoded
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
   * Build request headers
   *
   * @param _includeAuth - DEPRECATED: Auth is now handled via HttpOnly cookies
   * @param isFormData - Whether request body is FormData (skip Content-Type)
   * @returns Headers object for fetch request
   *
   * TEAM NOTE: Authentication is now handled via HttpOnly cookies.
   * The browser automatically sends the "token" cookie with each request
   * when credentials: 'include' is set (see fetchOptions in request method).
   *
   * NOTE: For FormData, browser automatically sets Content-Type with boundary
   */
  private static getHeaders(_includeAuth: boolean, isFormData: boolean): HeadersInit {
    const headers: HeadersInit = {
      Accept: 'application/json',
    };

    // Don't set Content-Type for FormData - browser sets it with boundary
    if (!isFormData) {
      headers['Content-Type'] = 'application/json';
    }

    // Auth is now handled via HttpOnly cookies - no Authorization header needed
    // The cookie is automatically sent with credentials: 'include'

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
      return;
    }

    this.isHandling401 = true;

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
    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

    // Handler for external abort signal - defined as named function for cleanup
    const onExternalAbort = () => timeoutController.abort();

    // Listen to external signal if provided
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Request was cancelled.', 'AbortError');
      }
      externalSignal.addEventListener('abort', onExternalAbort);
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
        // If external signal was aborted, it's user cancellation
        if (externalSignal?.aborted) {
          throw new DOMException('Request was cancelled.', 'AbortError');
        }
        // Otherwise it was our timeout
        throw new DOMException('Request timed out.', 'TimeoutError');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      // Clean up event listener to prevent memory leaks
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  /**
   * Handle and normalize API responses
   *
   * RESPONSIBILITIES:
   * -----------------
   * 1. Detect 401 and trigger global logout
   * 2. Parse JSON response body
   * 3. Return ApiResponse<T> with payload in `data` field
   * 4. Extract error messages from various formats
   *
   * @param response - Raw fetch Response object
   * @returns ApiResponse<T> with metadata at top level, payload in data
   */
  private static async handleResponse<T = unknown>(response: Response): Promise<ApiResponse<T>> {
    const status = response.status;

    try {
      // Handle 401 globally (session expired)
      if (status === 401) {
        this.handleUnauthorized();
        return {
          success: false,
          error: this.getErrorMessage(401),
        };
      }

      // Parse response body (handles empty responses gracefully)
      const body = await response.json().catch(() => ({}));

      // Handle non-OK responses (4xx, 5xx)
      // FastAPI's HTTPException wraps errors in { detail: { ... } }
      if (!response.ok) {
        const detail = body?.detail;
        const errorSource = typeof detail === 'object' ? detail : body;
        const errorMsg = this.getErrorMessage(
          status,
          errorSource?.error || errorSource?.message || (typeof detail === 'string' ? detail : undefined),
        );
        return {
          success: false,
          error: errorMsg,
          message: errorSource?.message,
          data: body?.data as T,
        };
      }

      // Success response - backend should return { success, data: {...} }
      return {
        success: body.success ?? true,
        message: body.message,
        data: body.data as T,
      };
    } catch (error) {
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
   * @returns ApiResponse<T> with metadata at top level, payload in data
   *
   * TEAM NOTE: You typically won't call this directly - use get/post/put/delete instead
   */
  private static async request<T = unknown>(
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
      // Required for MFA flow - backend uses session cookies before JWT is issued
      credentials: 'include',
    };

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
          await this.sleep(delay);
          continue;
        }

        return this.handleResponse<T>(response);

      } catch (error) {
        lastError = error;

        // Handle timeout
        if (error instanceof DOMException && error.name === 'TimeoutError') {
          return {
            success: false,
            error: this.getErrorMessage(408),
          };
        }

        // Handle user cancellation
        if (error instanceof DOMException && error.name === 'AbortError') {
          return {
            success: false,
            error: 'Request was cancelled.',
          };
        }

        // Check if should retry
        if (attempt < maxAttempts && this.isRetryable(error, lastStatus)) {
          const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await this.sleep(delay);
          continue;
        }

        // Final attempt failed
        return {
          success: false,
          error: error instanceof Error
            ? error.message
            : 'Network error. Please check your connection.',
        };
      }
    }

    // Should not reach here, but safety return using lastError for debugging
    return {
      success: false,
      error: lastError instanceof Error
        ? `Request failed: ${lastError.message}`
        : 'Request failed after multiple attempts. Please try again.',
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
  static async get<T = unknown>(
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
  static async post<T = unknown>(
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
  static async put<T = unknown>(
    endpoint: string,
    body?: unknown | FormData,
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'PUT', body);
  }

  /**
   * PATCH request
   *
   * @param endpoint - API endpoint
   * @param body - Request body (will be JSON stringified unless FormData)
   * @param includeAuth - Include authorization header (default: true)
   * @param options - Additional request options (timeout, signal, etc.)
   *
   * @example
   * const response = await ApiClient.patch('/users/123', { status: 'active' });
   */
  static async patch<T = unknown>(
    endpoint: string,
    body?: unknown | FormData,
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'PATCH', body);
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
  static async delete<T = unknown>(
    endpoint: string,
    includeAuth = true,
    options: RequestOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, includeAuth, options, 'DELETE');
  }
}
