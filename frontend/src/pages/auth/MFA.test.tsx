/**
 * MFA Verification Page Component Tests
 *
 * Tests for:
 * - Form rendering and accessibility
 * - OTP input validation
 * - Verify submission
 * - Email code request
 * - Navigation
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import MFA from './MFA';
import { mfaService } from '../../services/mfaService';

// Mock modules
vi.mock('../../services/mfaService', () => ({
  mfaService: {
    verifyMfa: vi.fn(),
    requestEmailOtp: vi.fn(),
  },
}));

const mockNavigate = vi.fn();
const mockSetToken = vi.fn();
const mockLogout = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    setToken: mockSetToken,
    logout: mockLogout,
  }),
}));

// Wrapper component with Router
const renderMFA = () => {
  return render(
    <BrowserRouter>
      <MFA />
    </BrowserRouter>
  );
};

describe('MFA Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('Rendering', () => {
    it('should render MFA form with all elements', () => {
      renderMFA();

      expect(screen.getByLabelText(/authentication code/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /verify/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /email the code/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /back to login/i })).toBeInTheDocument();
    });

    it('should have correct form accessibility attributes', () => {
      renderMFA();

      const form = screen.getByRole('form', { name: /mfa verification form/i });
      expect(form).toBeInTheDocument();

      const otpInput = screen.getByLabelText(/authentication code/i);
      expect(otpInput).toHaveAttribute('aria-required', 'true');
      expect(otpInput).toHaveAttribute('inputMode', 'numeric');
      expect(otpInput).toHaveAttribute('maxLength', '6');
    });

    it('should auto-focus OTP input on mount', () => {
      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      expect(document.activeElement).toBe(otpInput);
    });

    it('should disable verify button when OTP is less than 6 digits', () => {
      renderMFA();

      const verifyButton = screen.getByRole('button', { name: /verify/i });
      expect(verifyButton).toBeDisabled();
    });
  });

  describe('OTP Input', () => {
    it('should only accept numeric input', async () => {
      vi.useRealTimers();
      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      await userEvent.type(otpInput, 'abc123def456');

      // Only numbers should be in the input
      expect(otpInput).toHaveValue('123456');
    });

    it('should limit input to 6 digits', async () => {
      vi.useRealTimers();
      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      await userEvent.type(otpInput, '12345678901234');

      expect(otpInput).toHaveValue('123456');
    });

    it('should show length hint while typing', async () => {
      vi.useRealTimers();
      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      await userEvent.type(otpInput, '123');

      expect(screen.getByText(/code must be 6 digits/i)).toBeInTheDocument();
    });

    it('should enable verify button when 6 digits entered', async () => {
      vi.useRealTimers();
      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      await userEvent.type(otpInput, '123456');

      const verifyButton = screen.getByRole('button', { name: /verify/i });
      expect(verifyButton).not.toBeDisabled();
    });
  });

  describe('Verify Submission', () => {
    it('should call mfaService.verifyMfa with trimmed code', async () => {
      vi.useRealTimers();
      vi.mocked(mfaService.verifyMfa).mockResolvedValue({
        success: true,
        token: 'jwt-token',
      });

      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      const verifyButton = screen.getByRole('button', { name: /verify/i });

      await userEvent.type(otpInput, '123456');
      await userEvent.click(verifyButton);

      await waitFor(() => {
        expect(mfaService.verifyMfa).toHaveBeenCalledWith('123456');
      });
    });

    it('should show loading state during verification', async () => {
      vi.useRealTimers();
      vi.mocked(mfaService.verifyMfa).mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve({ success: true, token: 'token' }), 100))
      );

      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      const verifyButton = screen.getByRole('button', { name: /verify/i });

      await userEvent.type(otpInput, '123456');
      await userEvent.click(verifyButton);

      expect(screen.getAllByText(/verifying/i).length).toBeGreaterThan(0);
    });

    it('should navigate to /modules on successful verification', async () => {
      vi.useRealTimers();
      vi.mocked(mfaService.verifyMfa).mockResolvedValue({
        success: true,
        token: 'jwt-token',
      });

      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      const verifyButton = screen.getByRole('button', { name: /verify/i });

      await userEvent.type(otpInput, '123456');
      await userEvent.click(verifyButton);

      await waitFor(() => {
        expect(mockSetToken).toHaveBeenCalledWith('jwt-token');
      });

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith('/modules', { replace: true });
      }, { timeout: 2000 });
    });

    it('should show error on invalid code', async () => {
      vi.useRealTimers();
      vi.mocked(mfaService.verifyMfa).mockResolvedValue({
        success: false,
        error: 'Invalid code',
      });

      renderMFA();

      const otpInput = screen.getByLabelText(/authentication code/i);
      const verifyButton = screen.getByRole('button', { name: /verify/i });

      await userEvent.type(otpInput, '000000');
      await userEvent.click(verifyButton);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/invalid code/i);
      });
    });
  });

  describe('Email Code Request', () => {
    it('should call mfaService.requestEmailOtp when email button clicked', async () => {
      vi.useRealTimers();
      vi.mocked(mfaService.requestEmailOtp).mockResolvedValue({
        success: true,
        message: 'Code sent to your email',
      });

      renderMFA();

      const emailButton = screen.getByRole('button', { name: /email the code/i });
      await userEvent.click(emailButton);

      await waitFor(() => {
        expect(mfaService.requestEmailOtp).toHaveBeenCalled();
      });
    });

    it('should show cooldown after successful email request', async () => {
      vi.useRealTimers();
      vi.mocked(mfaService.requestEmailOtp).mockResolvedValue({
        success: true,
        message: 'Code sent',
      });

      renderMFA();

      const emailButton = screen.getByRole('button', { name: /email the code/i });
      await userEvent.click(emailButton);

      await waitFor(() => {
        expect(screen.getByText(/retry in/i)).toBeInTheDocument();
      });
    });
  });

  describe('Navigation', () => {
    it('should navigate to login when back to login clicked', async () => {
      vi.useRealTimers();
      renderMFA();

      const backButton = screen.getByRole('button', { name: /back to login/i });
      await userEvent.click(backButton);

      expect(mockLogout).toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
    });
  });
});
