/**
 * Forgot Password Page Component Tests
 *
 * Tests for:
 * - Form rendering and accessibility
 * - Email validation
 * - Form submission
 * - Success state
 * - Error handling
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import ForgotPassword from './ForgotPassword';
import { authService } from '../../services/authService';

// Mock modules
vi.mock('../../services/authService', () => ({
  authService: {
    requestPasswordReset: vi.fn(),
  },
}));

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// Wrapper component with Router
const renderForgotPassword = () => {
  return render(
    <BrowserRouter>
      <ForgotPassword />
    </BrowserRouter>
  );
};

describe('ForgotPassword Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('Rendering', () => {
    it('should render forgot password form with all elements', () => {
      renderForgotPassword();

      expect(screen.getByLabelText('Email')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /send reset link/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /back to login/i })).toBeInTheDocument();
      expect(screen.getByText(/remember your password/i)).toBeInTheDocument();
    });

    it('should have correct form accessibility attributes', () => {
      renderForgotPassword();

      const form = screen.getByRole('form', { name: /forgot password form/i });
      expect(form).toBeInTheDocument();

      const emailInput = screen.getByLabelText('Email');
      expect(emailInput).toHaveAttribute('aria-required', 'true');
      expect(emailInput).toHaveAttribute('type', 'email');
    });

    it('should auto-focus email input on mount', () => {
      renderForgotPassword();

      const emailInput = screen.getByLabelText('Email');
      expect(document.activeElement).toBe(emailInput);
    });
  });

  describe('Form Validation', () => {
    it('should show error when email is empty on submit', async () => {
      renderForgotPassword();

      const submitButton = screen.getByRole('button', { name: /send reset link/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/email is required/i)).toBeInTheDocument();
      });
    });

    it('should show error for invalid email format', async () => {
      renderForgotPassword();

      const emailInput = screen.getByLabelText('Email');
      await userEvent.type(emailInput, 'invalid-email');
      fireEvent.blur(emailInput);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
    });

    it('should clear error when user types in email field', async () => {
      renderForgotPassword();

      // Submit to trigger error
      const submitButton = screen.getByRole('button', { name: /send reset link/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/email is required/i)).toBeInTheDocument();
      });

      // Type in email field
      const emailInput = screen.getByLabelText('Email');
      await userEvent.type(emailInput, 't');

      // Error should be cleared
      expect(screen.queryByText(/email is required/i)).not.toBeInTheDocument();
    });
  });

  describe('Form Submission', () => {
    it('should call authService.requestPasswordReset with trimmed email', async () => {
      vi.mocked(authService.requestPasswordReset).mockResolvedValue({
        success: true,
        message: 'Reset link sent',
      });

      renderForgotPassword();

      const emailInput = screen.getByLabelText('Email');
      const submitButton = screen.getByRole('button', { name: /send reset link/i });

      await userEvent.type(emailInput, '  test@example.com  ');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(authService.requestPasswordReset).toHaveBeenCalledWith('test@example.com');
      });
    });

    it('should show loading state during submission', async () => {
      vi.mocked(authService.requestPasswordReset).mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ success: true }), 100))
      );

      renderForgotPassword();

      const emailInput = screen.getByLabelText('Email');
      const submitButton = screen.getByRole('button', { name: /send reset link/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.click(submitButton);

      expect(screen.getAllByText(/sending/i).length).toBeGreaterThan(0);
      expect(submitButton).toBeDisabled();
    });

    it('should show success state after successful submission', async () => {
      vi.mocked(authService.requestPasswordReset).mockResolvedValue({
        success: true,
        message: 'Reset link sent',
      });

      renderForgotPassword();

      const emailInput = screen.getByLabelText('Email');
      const submitButton = screen.getByRole('button', { name: /send reset link/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/check your email/i)).toBeInTheDocument();
      });
    });
  });

  describe('Error Handling', () => {
    it('should show error when email not found', async () => {
      vi.mocked(authService.requestPasswordReset).mockResolvedValue({
        success: false,
        emailFound: false,
      });

      renderForgotPassword();

      const emailInput = screen.getByLabelText('Email');
      const submitButton = screen.getByRole('button', { name: /send reset link/i });

      await userEvent.type(emailInput, 'unknown@example.com');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/no account found/i)).toBeInTheDocument();
      });
    });
  });

  describe('Navigation', () => {
    it('should navigate to login when back button clicked', async () => {
      renderForgotPassword();

      const backButton = screen.getByRole('button', { name: /back to login/i });
      await userEvent.click(backButton);

      expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
    });

    it('should have link to login page', () => {
      renderForgotPassword();

      const loginLink = screen.getByRole('link', { name: /login here/i });
      expect(loginLink).toHaveAttribute('href', '/login');
    });
  });
});
