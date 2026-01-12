/**
 * Login Page Component Tests
 *
 * Tests for:
 * - Form rendering and accessibility
 * - Email/password validation
 * - Form submission flows
 * - MFA redirect scenarios
 * - Error handling
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import Login from './Login';
import { authService } from '../../services/authService';

// Mock modules
vi.mock('../../services/authService', () => ({
  authService: {
    login: vi.fn(),
  },
}));

const mockNavigate = vi.fn();
const mockSetToken = vi.fn();
const mockSetPendingToken = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useLocation: () => ({ state: null, search: '' }),
  };
});

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    setToken: mockSetToken,
    setPendingToken: mockSetPendingToken,
  }),
}));

// Wrapper component with Router
const renderLogin = () => {
  return render(
    <BrowserRouter>
      <Login />
    </BrowserRouter>
  );
};

describe('Login Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('Rendering', () => {
    it('should render login form with all elements', () => {
      renderLogin();

      // Use getByLabelText with exact match or get by ID to avoid matching toggle button
      expect(screen.getByLabelText('Email')).toBeInTheDocument();
      expect(screen.getByLabelText('Password')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /login/i })).toBeInTheDocument();
      expect(screen.getByText(/forgot password/i)).toBeInTheDocument();
      expect(screen.getByText(/don't have an account/i)).toBeInTheDocument();
    });

    it('should have correct form accessibility attributes', () => {
      renderLogin();

      const form = screen.getByRole('form', { name: /login form/i });
      expect(form).toBeInTheDocument();

      const emailInput = screen.getByLabelText('Email');
      expect(emailInput).toHaveAttribute('aria-required', 'true');
      expect(emailInput).toHaveAttribute('type', 'email');

      const passwordInput = screen.getByLabelText('Password');
      expect(passwordInput).toHaveAttribute('aria-required', 'true');
      expect(passwordInput).toHaveAttribute('type', 'password');
    });

    it('should auto-focus email input on mount', () => {
      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      expect(document.activeElement).toBe(emailInput);
    });

    it('should clear tokens from localStorage on mount', () => {
      localStorage.setItem('token', 'old-token');
      localStorage.setItem('pendingToken', 'old-pending');

      renderLogin();

      expect(localStorage.getItem('token')).toBeNull();
      expect(localStorage.getItem('pendingToken')).toBeNull();
    });
  });

  describe('Form Validation', () => {
    it('should show error when email is empty on submit', async () => {
      renderLogin();

      const submitButton = screen.getByRole('button', { name: /login/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/email is required/i)).toBeInTheDocument();
      });
    });

    it('should show error when password is empty on submit', async () => {
      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      await userEvent.type(emailInput, 'test@example.com');

      const submitButton = screen.getByRole('button', { name: /login/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/password is required/i)).toBeInTheDocument();
      });
    });

    it('should show error for invalid email format', async () => {
      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      await userEvent.type(emailInput, 'invalid-email');
      fireEvent.blur(emailInput);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
    });

    it('should clear email error when user types', async () => {
      renderLogin();

      // Submit empty form to trigger error
      const submitButton = screen.getByRole('button', { name: /login/i });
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

  describe('Password Visibility Toggle', () => {
    it('should toggle password visibility when button is clicked', async () => {
      renderLogin();

      const passwordInput = screen.getByLabelText('Password');
      const toggleButton = screen.getByRole('button', { name: /show password/i });

      // Initially password type
      expect(passwordInput).toHaveAttribute('type', 'password');

      // Click toggle
      await userEvent.click(toggleButton);
      expect(passwordInput).toHaveAttribute('type', 'text');

      // Click again - button now says "Hide password"
      const hideButton = screen.getByRole('button', { name: /hide password/i });
      await userEvent.click(hideButton);
      expect(passwordInput).toHaveAttribute('type', 'password');
    });
  });

  describe('Form Submission', () => {
    it('should call authService.login with trimmed credentials', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: true,
        token: 'jwt-token',
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, '  test@example.com  ');
      await userEvent.type(passwordInput, 'password123');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(authService.login).toHaveBeenCalledWith(
          'test@example.com',
          'password123'
        );
      });
    });

    it('should show loading state during submission', async () => {
      vi.mocked(authService.login).mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ success: true, token: 'token' }), 100))
      );

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'password123');
      await userEvent.click(submitButton);

      // Multiple elements match "signing in" - button text and sr-only announcement
      expect(screen.getAllByText(/signing in/i).length).toBeGreaterThan(0);
      expect(submitButton).toBeDisabled();
    });

    it('should navigate to /modules on successful login', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: true,
        token: 'jwt-token',
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'password123');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(mockSetToken).toHaveBeenCalledWith('jwt-token');
      });

      // Navigate happens after timeout
      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith('/modules', { replace: true });
      }, { timeout: 1000 });
    });

    it('should navigate to /mfa when MFA is required', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: true,
        requiresMfa: true,
        token: 'pending-token',
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'password123');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(mockSetPendingToken).toHaveBeenCalledWith('pending-token');
        expect(mockNavigate).toHaveBeenCalledWith('/mfa', { replace: true });
      });
    });

    it('should navigate to /mfa/enroll when MFA enrollment is required', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: true,
        requiresMfaEnrollment: true,
        token: 'pending-token',
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'password123');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(mockSetPendingToken).toHaveBeenCalledWith('pending-token');
        expect(mockNavigate).toHaveBeenCalledWith('/mfa/enroll', { replace: true });
      });
    });
  });

  describe('Error Handling', () => {
    it('should show error message on failed login', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: false,
        error: 'Invalid credentials',
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'wrongpassword');
      await userEvent.click(submitButton);

      // Error appears in password error message (role="alert") and possibly in toast
      await waitFor(() => {
        const alerts = screen.getAllByRole('alert');
        const hasCredentialsError = alerts.some(
          (alert) => alert.textContent?.toLowerCase().includes('invalid credentials')
        );
        expect(hasCredentialsError).toBe(true);
      });
    });

    it('should clear password field on failed login', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: false,
        error: 'Invalid credentials',
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'wrongpassword');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(passwordInput).toHaveValue('');
      });
    });

    it('should show generic error message when no token returned', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        success: true,
        // No token
      });

      renderLogin();

      const emailInput = screen.getByLabelText('Email');
      const passwordInput = screen.getByLabelText('Password');
      const submitButton = screen.getByRole('button', { name: /login/i });

      await userEvent.type(emailInput, 'test@example.com');
      await userEvent.type(passwordInput, 'password123');
      await userEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/no session was created/i);
      });
    });
  });

  describe('Navigation Links', () => {
    it('should have link to forgot password page', () => {
      renderLogin();

      const forgotLink = screen.getByRole('link', { name: /forgot password/i });
      expect(forgotLink).toHaveAttribute('href', '/forgot-password');
    });

    it('should have link to register page', () => {
      renderLogin();

      const registerLink = screen.getByRole('link', { name: /register here/i });
      expect(registerLink).toHaveAttribute('href', '/register');
    });
  });
});
