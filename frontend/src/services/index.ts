// Services
export { ApiClient } from './client';
export type { ApiResponse, User, RequestOptions } from './client';

export { authService } from './authService';
export type {
  LoginRequest,
  RegisterRequest,
  PasswordResetRequest,
  PasswordResetConfirm,
  LoginResult,
  RegisterResult,
  CurrentUserResult,
  PasswordResetRequestResult,
  PasswordResetConfirmResult,
} from './authService';

export { mfaService } from './mfaService';
export type {
  MfaVerifyRequest,
  MfaVerifyResult,
  EmailOtpResult,
  MfaEnrollResult,
  MfaEnrollVerifyResult,
} from './mfaService';

export { licenseService } from './licenseService';
export type {
  LicenseMap,
  ModulesResponse,
  ModuleCheckResponse,
  LicenseResult,
} from './licenseService';

export { moduleService } from './moduleService';