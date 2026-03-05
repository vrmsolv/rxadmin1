/**
 * Register Page Component Tests
 *
 * Tests for:
 * - Form rendering and accessibility
 * - Field validations
 * - Password strength indicator
 * - Form submission flows
 * - Error handling
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import Register from './Register';
import { authService } from '../../services/authService';

// Mock modules
vi.mock('../../services/authService', () => ({
  authService: {
    register: vi.fn(),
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
const renderRegister = () => {
  return render(
    <BrowserRouter>
      <Register />
    </BrowserRouter>
  );
};

describe('Register Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('Rendering', () => {
    it('should render registration form with all elements', () => {
      renderRegister();

      expect(screen.getByLabelText('Email')).toBeInTheDocument();
      expect(screen.getByLabelText('Client ID')).toBeInTheDocument();
      expect(screen.getByLabelText('Password')).toBeInTheDocument();
      expect(screen.getByLabelText('Confirm Password')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /register/i })).toBeInTheDocument();
      expect(screen.getByText(/already have an account/i)).toBeInTheDocument();
    });

    it('should have correct form accessibility attributes', () => {
      renderRegister();

      const form = screen.getByRole('form', { name: /registration form/i });
      expect(form).toBeInTheDocument();

      const emailInput = screen.getByLabelText('Email');
      expect(emailInput).toHaveAttribute('aria-required', 'true');
      expect(emailInput).toHaveAttribute('type', 'email');

      const clientIdInput = screen.getByLabelText('Client ID');
      expect(clientIdInput).toHaveAttribute('aria-required', 'true');

      const passwordInput = screen.getByLabelText('Password');
      expect(passwordInput).toHaveAttribute('aria-required', 'true');

      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      expect(confirmPasswordInput).toHaveAttribute('aria-required', 'true');
    });

    it('should auto-focus email input on mount', () => {
      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      expect(document.activeElement).toBe(emailInput);
    });
  });

  describe('Form Validation', () => {
    it('should show error when email is empty on submit', async () => {
      renderRegister();

      const submitButton = screen.getByRole('button', { name: /register/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/email is required/i)).toBeInTheDocument();
      });
    });

    it('should show error for invalid email format', async () => {
      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      await userEvent.type(emailInput, 'invalid-email');
      fireEvent.blur(emailInput);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
    });

    it('should show error when client ID is empty on submit', async () => {
      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      await userEvent.type(emailInput, 'test@example.com');

      const submitButton = screen.getByRole('button', { name: /register/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/client id is required/i)).toBeInTheDocument();
      });
    });

    it('should show error when password is empty on submit', async () => {
      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      const clientIdInput = screen.getByLabelText('Client ID');

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(clientIdInput, 'CLIENT-001');

      const submitButton = screen.getByRole('button', { name: /register/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/password is required/i)).toBeInTheDocument();
      });
    });

    it('should show error when passwords do not match', async () => {
      renderRegister();

      const passwordInput = screen.getByLabelText('Password');
      const confirmPasswordInput = screen.getByLabelText('Confirm Password');

      await userEvent.type(passwordInput, 'Password123!');
      await userEvent.type(confirmPasswordInput, 'Different123!');

      await waitFor(() => {
        expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
      });
    });

    it('should clear error when user types in email field', async () => {
      renderRegister();

      // Submit to trigger error
      const submitButton = screen.getByRole('button', { name: /register/i });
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

  describe('Password Visibility Toggles', () => {
    it('should toggle password visibility', async () => {
      renderRegister();

      const passwordInput = screen.getByLabelText('Password');
      const toggleButtons = screen.getAllByRole('button', { name: /show password/i });
      const passwordToggle = toggleButtons[0];

      expect(passwordInput).toHaveAttribute('type', 'password');

      await userEvent.click(passwordToggle);
      expect(passwordInput).toHaveAttribute('type', 'text');

      const hideButton = screen.getAllByRole('button', { name: /hide password/i })[0];
      await userEvent.click(hideButton);
      expect(passwordInput).toHaveAttribute('type', 'password');
    });

    it('should toggle confirm password visibility', async () => {
      renderRegister();

      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      const toggleButtons = screen.getAllByRole('button', { name: /show password/i });
      const confirmToggle = toggleButtons[1];

      expect(confirmPasswordInput).toHaveAttribute('type', 'password');

      await userEvent.click(confirmToggle);
      expect(confirmPasswordInput).toHaveAttribute('type', 'text');
    });
  });

  describe('Form Submission', () => {
    it('should call authService.register with trimmed values', async () => {
      vi.mocked(authService.register).mockResolvedValue({
        success: true,
        message: 'Account created successfully!',
      });

      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      const clientIdInput = screen.getByLabelText('Client ID');
      const passwordInput = screen.getByLabelText('Password');
      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      const submitButton = screen.getByRole('button', { name: /register/i });

      await userEvent.type(emailInput, '  test@example.com  ');
      await userEvent.type(clientIdInput, '  CLIENT-001  ');
      await userEvent.type(passwordInput, 'Password123!');
      await userEvent.type(confirmPasswordInput, 'Password123!');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(authService.register).toHaveBeenCalledWith({
          email: 'test@example.com',
          client_id: 'CLIENT-001',
          password: 'Password123!',
        });
      });
    });

    it('should show loading state during submission', async () => {
      vi.mocked(authService.register).mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ success: true }), 100))
      );

      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      const clientIdInput = screen.getByLabelText('Client ID');
      const passwordInput = screen.getByLabelText('Password');
      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      const submitButton = screen.getByRole('button', { name: /register/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(clientIdInput, 'CLIENT-001');
      await userEvent.type(passwordInput, 'Password123!');
      await userEvent.type(confirmPasswordInput, 'Password123!');
      await userEvent.click(submitButton);

      expect(screen.getAllByText(/creating account/i).length).toBeGreaterThan(0);
      expect(submitButton).toBeDisabled();
    });

    it('should navigate to login on successful registration', async () => {
      vi.mocked(authService.register).mockResolvedValue({
        success: true,
        message: 'Account created successfully!',
      });

      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      const clientIdInput = screen.getByLabelText('Client ID');
      const passwordInput = screen.getByLabelText('Password');
      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      const submitButton = screen.getByRole('button', { name: /register/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(clientIdInput, 'CLIENT-001');
      await userEvent.type(passwordInput, 'Password123!');
      await userEvent.type(confirmPasswordInput, 'Password123!');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith('/', {
          replace: true,
          state: {
            message: 'Account created successfully!',
            type: 'success',
          },
        });
      });
    });
  });

  describe('Error Handling', () => {
    it('should show error on registration failure', async () => {
      vi.mocked(authService.register).mockResolvedValue({
        success: false,
        error: 'User already exists',
      });

      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      const clientIdInput = screen.getByLabelText('Client ID');
      const passwordInput = screen.getByLabelText('Password');
      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      const submitButton = screen.getByRole('button', { name: /register/i });

      await userEvent.type(emailInput, 'existing@example.com');
      await userEvent.type(clientIdInput, 'CLIENT-001');
      await userEvent.type(passwordInput, 'Password123!');
      await userEvent.type(confirmPasswordInput, 'Password123!');
      await userEvent.click(submitButton);

      // Error appears in toast
      await waitFor(() => {
        const alerts = screen.getAllByRole('alert');
        const hasError = alerts.some(
          (alert) => alert.textContent?.toLowerCase().includes('already exists')
        );
        expect(hasError).toBe(true);
      });
    });

    it('should show weak password error', async () => {
      renderRegister();

      const emailInput = screen.getByLabelText('Email');
      const clientIdInput = screen.getByLabelText('Client ID');
      const passwordInput = screen.getByLabelText('Password');
      const confirmPasswordInput = screen.getByLabelText('Confirm Password');
      const submitButton = screen.getByRole('button', { name: /register/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(clientIdInput, 'CLIENT-001');
      await userEvent.type(passwordInput, 'weak');
      await userEvent.type(confirmPasswordInput, 'weak');
      await userEvent.click(submitButton);

      await waitFor(() => {
        // Should show password needs error
        expect(screen.getByText(/password needs/i)).toBeInTheDocument();
      });
    });
  });

  describe('Navigation Links', () => {
    it('should have link to login page', () => {
      renderRegister();

      const loginLink = screen.getByRole('link', { name: /login here/i });
      expect(loginLink).toHaveAttribute('href', '/login');
    });
  });
});
