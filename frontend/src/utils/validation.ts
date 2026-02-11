/**
 * Auth Validation Utilities
 *
 * Location: src/utils/validation.ts
 *
 * Shared validation functions for all auth pages.
 * Returns consistent { valid, error } objects.
 *
 * BOUNDARY CONDITIONS:
 * - Email: 5-254 chars, local part ≤ 64 chars
 * - Password: 8-64 chars (bcrypt-safe limit)
 * - Client ID: 2-50 chars, alphanumeric + hyphen + underscore
 * - OTP: 6-8 digits (future-proof for TOTP standard changes)
 * - Client Name: 2-100 chars
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

// ===========================
// Constants
// ===========================

export const VALIDATION_LIMITS = {
  EMAIL_MIN: 5,
  EMAIL_MAX: 254,
  EMAIL_LOCAL_MAX: 64,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 64,
  CLIENT_ID_MIN: 2,
  CLIENT_ID_MAX: 50,
  CLIENT_NAME_MIN: 2,
  CLIENT_NAME_MAX: 100,
  OTP_MIN: 6,
  OTP_MAX: 8,
} as const;

// ===========================
// Email Validation
// ===========================

/**
 * Validate email format and length
 * @param email - Email string to validate
 * @returns ValidationResult with error message if invalid
 *
 * Rules:
 * - Required
 * - Valid email format (RFC 5322 simplified)
 * - Total length: 5-254 characters
 * - Local part (before @): max 64 characters
 */
export const validateEmail = (email: string): ValidationResult => {
  const trimmed = email.trim();

  if (!trimmed) {
    return { valid: false, error: 'Email is required' };
  }

  if (trimmed.length < VALIDATION_LIMITS.EMAIL_MIN) {
    return { valid: false, error: `Email must be at least ${VALIDATION_LIMITS.EMAIL_MIN} characters` };
  }

  if (trimmed.length > VALIDATION_LIMITS.EMAIL_MAX) {
    return { valid: false, error: `Email must be ${VALIDATION_LIMITS.EMAIL_MAX} characters or less` };
  }

  // Check local part length (before @)
  const atIndex = trimmed.indexOf('@');
  if (atIndex > VALIDATION_LIMITS.EMAIL_LOCAL_MAX) {
    return { valid: false, error: `Email username (before @) must be ${VALIDATION_LIMITS.EMAIL_LOCAL_MAX} characters or less` };
  }

  // RFC 5322 simplified email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(trimmed)) {
    return { valid: false, error: 'Please enter a valid email address' };
  }

  return { valid: true };
};

// ===========================
// Password Validation
// ===========================

/**
 * Validate password meets minimum requirements
 * @param password - Password to validate
 * @returns ValidationResult with error message if invalid
 *
 * Rules:
 * - Required
 * - Length: 8-64 characters (bcrypt uses first 72 bytes, 64 chars is safe)
 */
export const validatePassword = (password: string): ValidationResult => {
  if (!password) {
    return { valid: false, error: 'Password is required' };
  }

  if (password.length < VALIDATION_LIMITS.PASSWORD_MIN) {
    return { valid: false, error: `Password must be at least ${VALIDATION_LIMITS.PASSWORD_MIN} characters` };
  }

  if (password.length > VALIDATION_LIMITS.PASSWORD_MAX) {
    return { valid: false, error: `Password must be ${VALIDATION_LIMITS.PASSWORD_MAX} characters or less` };
  }

  return { valid: true };
};

/**
 * Validate password confirmation matches
 * @param password - Original password
 * @param confirmPassword - Confirmation password
 * @returns ValidationResult with error message if mismatch
 */
export const validatePasswordMatch = (password: string, confirmPassword: string): ValidationResult => {
  if (!confirmPassword) {
    return { valid: false, error: 'Please confirm your password' };
  }

  if (password !== confirmPassword) {
    return { valid: false, error: 'Passwords do not match' };
  }

  return { valid: true };
};

/**
 * Password strength requirements check
 * Returns array of unmet requirements
 */
export interface PasswordStrength {
  isStrong: boolean;
  requirements: {
    minLength: boolean;
    maxLength: boolean;
    hasUppercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  unmetRequirements: string[];
}

/**
 * Check password strength against requirements
 * @param password - Password to check
 * @returns PasswordStrength object with detailed status
 */
export const checkPasswordStrength = (password: string): PasswordStrength => {
  const requirements = {
    minLength: password.length >= VALIDATION_LIMITS.PASSWORD_MIN,
    maxLength: password.length <= VALIDATION_LIMITS.PASSWORD_MAX,
    hasUppercase: /[A-Z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const unmetRequirements: string[] = [];

  if (!requirements.minLength) {
    unmetRequirements.push(`At least ${VALIDATION_LIMITS.PASSWORD_MIN} characters`);
  }
  if (!requirements.maxLength) {
    unmetRequirements.push(`Maximum ${VALIDATION_LIMITS.PASSWORD_MAX} characters`);
  }
  if (!requirements.hasUppercase) {
    unmetRequirements.push('One uppercase letter');
  }
  if (!requirements.hasNumber) {
    unmetRequirements.push('One number');
  }
  if (!requirements.hasSpecial) {
    unmetRequirements.push('One special character');
  }

  return {
    isStrong: unmetRequirements.length === 0,
    requirements,
    unmetRequirements,
  };
};

// ===========================
// Client ID Validation
// ===========================

/**
 * Validate client ID format and length
 * @param clientId - Client ID to validate
 * @returns ValidationResult with error message if invalid
 *
 * Rules:
 * - Required
 * - Length: 2-50 characters
 * - Allowed characters: a-z, A-Z, 0-9, hyphen (-), underscore (_)
 */
export const validateClientId = (clientId: string): ValidationResult => {
  const trimmed = clientId.trim();

  if (!trimmed) {
    return { valid: false, error: 'Client ID is required' };
  }

  if (trimmed.length < VALIDATION_LIMITS.CLIENT_ID_MIN) {
    return { valid: false, error: `Client ID must be at least ${VALIDATION_LIMITS.CLIENT_ID_MIN} characters` };
  }

  if (trimmed.length > VALIDATION_LIMITS.CLIENT_ID_MAX) {
    return { valid: false, error: `Client ID must be ${VALIDATION_LIMITS.CLIENT_ID_MAX} characters or less` };
  }

  // Only alphanumeric, hyphen, underscore
  const clientIdRegex = /^[a-zA-Z0-9_-]+$/;
  if (!clientIdRegex.test(trimmed)) {
    return { valid: false, error: 'Client ID can only contain letters, numbers, hyphens, and underscores' };
  }

  return { valid: true };
};

// ===========================
// Client Name Validation
// ===========================

/**
 * Validate client name format and length
 * @param clientName - Client name to validate
 * @returns ValidationResult with error message if invalid
 *
 * Rules:
 * - Required
 * - Length: 2-100 characters
 * - Any printable characters allowed
 */
export const validateClientName = (clientName: string): ValidationResult => {
  const trimmed = clientName.trim();

  if (!trimmed) {
    return { valid: false, error: 'Client name is required' };
  }

  if (trimmed.length < VALIDATION_LIMITS.CLIENT_NAME_MIN) {
    return { valid: false, error: `Client name must be at least ${VALIDATION_LIMITS.CLIENT_NAME_MIN} characters` };
  }

  if (trimmed.length > VALIDATION_LIMITS.CLIENT_NAME_MAX) {
    return { valid: false, error: `Client name must be ${VALIDATION_LIMITS.CLIENT_NAME_MAX} characters or less` };
  }

  return { valid: true };
};

// ===========================
// OTP Validation
// ===========================

/**
 * Validate OTP code (6-8 digits)
 * @param otp - OTP string to validate
 * @returns ValidationResult
 *
 * Rules:
 * - Required
 * - Length: 6-8 digits (future-proof for TOTP standard)
 * - Digits only
 */
export const validateOtp = (otp: string): ValidationResult => {
  const cleaned = otp.replace(/\D/g, '');

  if (!cleaned) {
    return { valid: false, error: 'Please enter the verification code' };
  }

  if (cleaned.length < VALIDATION_LIMITS.OTP_MIN) {
    return { valid: false, error: `Code must be at least ${VALIDATION_LIMITS.OTP_MIN} digits` };
  }

  if (cleaned.length > VALIDATION_LIMITS.OTP_MAX) {
    return { valid: false, error: `Code must be ${VALIDATION_LIMITS.OTP_MAX} digits or less` };
  }

  return { valid: true };
};
