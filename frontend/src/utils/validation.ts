/**
 * Auth Validation Utilities
 * 
 * Location: src/features/auth/utils/validation.ts
 * 
 * Shared validation functions for all auth pages.
 * Returns consistent { valid, error } objects.
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validate email format
 * @param email - Email string to validate
 * @returns ValidationResult with error message if invalid
 */
export const validateEmail = (email: string): ValidationResult => {
  const trimmed = email.trim();
  
  if (!trimmed) {
    return { valid: false, error: 'Email is required' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(trimmed)) {
    return { valid: false, error: 'Please enter a valid email address' };
  }

  return { valid: true };
};

/**
 * Validate password meets minimum requirements
 * @param password - Password to validate
 * @param minLength - Minimum length (default: 8)
 * @returns ValidationResult with error message if invalid
 */
export const validatePassword = (password: string, minLength: number = 8): ValidationResult => {
  if (!password) {
    return { valid: false, error: 'Password is required' };
  }

  if (password.length < minLength) {
    return { valid: false, error: `Password must be at least ${minLength} characters` };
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
    hasUppercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  unmetRequirements: string[];
}

/**
 * Check password strength against requirements
 * @param password - Password to check
 * @param minLength - Minimum length (default: 8)
 * @returns PasswordStrength object with detailed status
 */
export const checkPasswordStrength = (password: string, minLength: number = 8): PasswordStrength => {
  const requirements = {
    minLength: password.length >= minLength,
    hasUppercase: /[A-Z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const unmetRequirements: string[] = [];
  
  if (!requirements.minLength) {
    unmetRequirements.push(`At least ${minLength} characters`);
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

/**
 * Validate OTP code (6 digits)
 * @param otp - OTP string to validate
 * @returns ValidationResult
 */
export const validateOtp = (otp: string): ValidationResult => {
  const cleaned = otp.replace(/\D/g, '');
  
  if (!cleaned) {
    return { valid: false, error: 'Please enter the verification code' };
  }

  if (cleaned.length < 6) {
    return { valid: false, error: 'Code must be 6 digits' };
  }

  return { valid: true };
};