# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Planned
- Auth page refactoring with shared layout components
- Redis caching for license checks
- Maintenance mode functionality

---

## [1.5.0] - 2024-12-23

### Added
- Barrel exports (index.ts files) for cleaner imports
- Module status field support

### Changed
- Reorganized folder structure
- Improved documentation with daily workflow

### Added

#### Authentication
- Login page with email/password
- Registration page with form validation
- Forgot Password flow
- Reset Password flow
- MFA verification page
- MFA enrollment page
- AuthLayout shared component
- CapsLockWarning component
- PasswordStrengthIndicator component

#### Module Landing
- ModuleLanding page with license-based access
- ModuleCard component
- ModuleGrid component
- TextFlip animation component
- useModules hook

#### Shared Components
- Toast notification system
- ProtectedRoute for route-level auth
- LoadingSkeleton for loading states
- OfflineIndicator for network status

#### Contexts
- AuthContext for authentication state management
- LicenseContext for module licensing

#### Services
- client.ts (API client with fetch wrapper)
- authService.ts (authentication API calls)
- mfaService.ts (MFA API calls)
- licenseService.ts (license verification)
- moduleService.ts (module data fetching)

#### Configuration
- Vite build configuration
- TypeScript configuration with path aliases
- Environment variable setup
- ESLint configuration

## [1.0.0] - 2024-12-22

### Initial Development
---

## Version Guidelines

### When to Update

| Version Part | When | Example |
|--------------|------|---------|
| PATCH (x.x.1) | Bug fixes, typo corrections | Fix MFA timer bug |
| MINOR (x.1.0) | New features, backward compatible | Add password strength meter |
| MAJOR (1.0.0) | Breaking changes | Restructure AuthContext API |

### How to Update

1. Update `package.json` version
2. Add entry to this CHANGELOG under new version header
3. Commit: `git commit -m "Release vX.X.X"`
4. Tag: `git tag vX.X.X`
5. Push: `git push && git push origin vX.X.X`

---

## Template for New Releases

```markdown
## [X.X.X] - YYYY-MM-DD

### Added
- New features

### Changed
- Changes to existing features

### Fixed
- Bug fixes

### Removed
- Removed features

### Security
- Security fixes
```