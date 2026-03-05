# MassRx Core (rxadmin)

Authentication, Module Landing, and Shared Components for the MassRx Healthcare Asset Management Platform.


---

## 📋 Overview

This repository contains the core frontend components shared across all MassRx modules:

- **Authentication:** Login, Register, MFA, Password Reset
- **Module Landing:** Module selection dashboard after login
- **Shared Components:** Reusable UI components
- **Contexts:** Authentication and License state management
- **Services:** API client and service layers

---


## 🛠 Tech Stack


| Technology | Version | Purpose |
|------------|---------|---------|
| React | 18.2.0 | UI Framework |
| TypeScript | 5.3.3 | Type Safety |
| Vite | 5.1.0 | Build Tool |
| React Router | 6.22.0 | Routing |
| Lucide React | 0.344.0 | Icons |
| CSS Modules | — | Scoped Styling |

---

## 📁 Directory Structure

```
massRxCore/
├── frontend/
│   ├── public/                    # Static assets (logos, images)
│   ├── src/
│   │   ├── components/
│   │   │   ├── auth/              # Auth-specific components
│   │   │   │   ├── AuthLayout.tsx
│   │   │   │   ├── AuthLayout.module.css
│   │   │   │   ├── CapsLockWarning.tsx
│   │   │   │   └── PasswordStrengthIndicator.tsx
│   │   │   │
│   │   │   ├── common/            # Shared UI components
│   │   │   │   ├── LoadingSkeleton.tsx
│   │   │   │   ├── OfflineIndicator.tsx
│   │   │   │   ├── ProtectedRoute.tsx
│   │   │   │   ├── ProtectedRoute.module.css
│   │   │   │   ├── TextFlip.tsx
│   │   │   │   ├── Toast.tsx
│   │   │   │   └── Toast.module.css
│   │   │   │
│   │   │   └── modules/           # Module landing components
│   │   │       ├── ModuleCard.tsx
│   │   │       ├── ModuleCard.module.css
│   │   │       ├── ModuleGrid.tsx
│   │   │       └── ModuleGrid.module.css
│   │   │
│   │   ├── contexts/
│   │   │   ├── AuthContext.tsx    # Authentication state
│   │   │   └── LicenseContext.tsx # Module licensing state
│   │   │
│   │   ├── hooks/
│   │   │   └── useModules.ts      # Module data hook
│   │   │
│   │   ├── pages/
│   │   │   ├── auth/              # Auth pages
│   │   │   │   ├── Login.tsx
│   │   │   │   ├── Register.tsx
│   │   │   │   ├── ForgotPassword.tsx
│   │   │   │   ├── ResetPassword.tsx
│   │   │   │   ├── MFA.tsx
│   │   │   │   └── MFAEnroll.tsx
│   │   │   │
│   │   │   └── modules/           # Module pages
│   │   │       ├── ModuleLanding.tsx
│   │   │       └── ModuleLanding.module.css
│   │   │
│   │   ├── services/
│   │   │   ├── client.ts          # API client (fetch wrapper)
│   │   │   ├── authService.ts     # Auth API calls
│   │   │   ├── mfaService.ts      # MFA API calls
│   │   │   ├── licenseService.ts  # License API calls
│   │   │   └── moduleService.ts   # Module API calls
│   │   │
│   │   ├── types/
│   │   │   └── module.types.ts    # TypeScript type definitions
│   │   │
│   │   ├── utils/
│   │   │   └── validation.ts      # Form validation utilities
│   │   │
│   │   ├── App.tsx                # Root component with routes
│   │   ├── main.tsx               # Entry point
│   │   ├── index.css              # Global styles
│   │   └── vite-env.d.ts          # Vite environment types
│   │
│   ├── .env.example               # Environment template
│   ├── .gitignore
│   ├── index.html                 # HTML entry
│   ├── package.json
│   ├── tsconfig.json
│   ├── tsconfig.node.json
│   └── vite.config.ts
│
└── backend/                       # Python Tornado backend
    └── ...
```

---

## 🚀 Getting Started

### Prerequisites

- Node.js >= 18.0.0
- npm >= 9.0.0

### Installation

```bash
# Clone repository
git clone https://github.com/deekollumasstech/rxadmin.git
cd rxadmin/frontend

# Install dependencies
npm install

# Setup environment
cp .env.example .env
```

### Development

```bash
# Start dev server (http://localhost:3000)
npm run dev
```

### Build

```bash
# Production build
npm run build

# Preview production build
npm run preview
```

---

## ⚙️ Environment Variables

| Variable | Description | Dev Value |
|----------|-------------|-----------|
| `VITE_API_URL` | Backend API URL | `` (empty for proxy) |
| `VITE_APP_NAME` | Application name | `MassRx` |
| `VITE_APP_VERSION` | App version | `1.0.0` |

**Important:** Leave `VITE_API_URL` empty for development. Vite proxy handles API routing.

```env
# .env (development)
VITE_API_URL=

# .env (production)
VITE_API_URL=https://app.massrx.com
```

---



## 📜 Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Build for production |
| `npm run preview` | Preview production build |
| `npm run lint` | Run ESLint |
| `npm run lint:fix` | Fix ESLint errors |
| `npm run type-check` | TypeScript type checking |

---

## 🔐 Access Control Architecture

MassRx uses a multi-layered access control system:

```
User Request
    ↓
┌─────────────────────────────────────────────────────────┐
│ Layer 1: AuthContext                                    │
│ Question: Is user logged in?                            │
│ Location: massRxCore (this repo)                        │
└─────────────────────────────────────────────────────────┘
    ↓
┌─────────────────────────────────────────────────────────┐
│ Layer 2: LicenseContext                                 │
│ Question: Does user have module license?                │
│ Location: massRxCore (this repo)                        │
└─────────────────────────────────────────────────────────┘
    ↓
┌─────────────────────────────────────────────────────────┐
│ Layer 3: ProtectedRoute                                 │
│ Question: Does user have required role?                 │
│ Location: massRxCore (this repo)                        │
└─────────────────────────────────────────────────────────┘
    ↓
┌─────────────────────────────────────────────────────────┐
│ Layer 4: PermissionContext                              │
│ Question: Does user have specific permission?           │
│ Location: Each module repo (RxCatalog, RxAsset, etc.)   │
└─────────────────────────────────────────────────────────┘
    ↓
Page Renders
```

---

## 🔗 Related Repositories

| Repository | Description | Port |
|------------|-------------|------|
| rxadmin (this) | Core auth & shared components | 3000 |
| rxcatalog | Equipment Database Module | 3002 |
| rxasset | Asset Management Module | 3001 |

---

## 📞 API Endpoints

### Authentication
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api_v1/auth/login` | User login |
| POST | `/api_v1/auth/register` | User registration |
| POST | `/api_v1/auth/logout` | User logout |
| POST | `/api_v1/auth/forgot-password` | Request password reset |
| POST | `/api_v1/auth/reset-password` | Reset password |

### MFA
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api_v1/mfa/verify` | Verify MFA code |
| POST | `/api_v1/mfa/enroll` | Enroll in MFA |
| POST | `/api_v1/mfa/send-email` | Send MFA code via email |

### Modules
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api_v1/modules` | Get available modules |
| GET | `/api_v1/licenses` | Get user's licenses |

---

## 🐛 Troubleshooting

### Common Issues

**1. API calls failing in development**
```
Symptom: Network errors, CORS issues
Solution: Ensure VITE_API_URL is empty in .env
```

**2. Styles look broken**
```
Symptom: Elements collapsed, spacing wrong
Solution: Use minimal index.css (no CSS reset)
```

**3. Module not found errors**
```
Symptom: Import path errors
Solution: Check tsconfig.json path aliases match vite.config.ts
```

---

# Contributing

---

## 📁 File Naming Conventions

| Type | Pattern | Example |
|------|---------|---------|
| Components | `PascalCase.tsx` | `ModuleCard.tsx` |
| CSS Modules | `PascalCase.module.css` | `ModuleCard.module.css` |
| Hooks | `useCamelCase.ts` | `useModules.ts` |
| Services | `camelCaseService.ts` | `authService.ts` |
| Types | `camelCase.types.ts` | `module.types.ts` |
| Utilities | `camelCase.ts` | `validation.ts` |

---

## 📂 Folder Structure Rules

### Components
- **auth/**: Auth-specific UI components (used only in auth pages)
- **common/**: Shared across entire app (5+ usages rule)
- **modules/**: Module landing specific components

### Pages
- One folder per feature area
- Page component + its CSS module together

### Services
- Static methods for GET requests
- Instance methods for mutations (POST/PUT/DELETE)
- All services handle 401 → logout automatically

---

## 🎨 Styling Guidelines

### Do
```css
/* Use CSS Modules */
.container {
  padding: 20px;
}

/* Use consistent spacing */
.card {
  margin-bottom: 16px;
  padding: 24px;
}
```

### Icons
- Use **Lucide React** only
- No emojis in UI
- Example: `import { User, Lock, Mail } from 'lucide-react';`

---

## 📝 Code Patterns

### Service Pattern

```typescript
// Static method for reads
static async getModules(): Promise<Module[]> {
  const response = await ApiClient.get('/modules');
  return response.modules;
}

// Instance method for writes
async createModule(data: ModuleData): Promise<Module> {
  const response = await this.client.post('/modules', data);
  return response.module;
}
```

### API Response Pattern

```typescript
// Check how your backend wraps data:

// If backend returns: { assets: [...] }
const assets = response.assets;

// If backend returns: { data: { assets: [...] } }
const assets = response.data.assets;

// Match the pattern to your backend's API structure
```

### Context Pattern

```typescript
// Provider wraps app
<AuthProvider>
  <LicenseProvider>
    <App />
  </LicenseProvider>
</AuthProvider>

// Usage in components
const { user, logout } = useAuth();
const { hasLicense } = useLicense();
```

---

## ✅ Pre-Commit Checklist

Before committing, verify:

- [ ] `npm run type-check` passes
- [ ] `npm run lint` passes
- [ ] No console.log statements (except errors)
- [ ] CSS Module class names are descriptive
- [ ] New components follow naming conventions
- [ ] Service methods handle errors properly

---

## 📅 Daily Workflow

### Start of Day
```bash
# 1. Pull latest changes
git pull

# 2. Install any new dependencies
npm install

# 3. Start dev server
npm run dev
```

### End of Day
```bash
# 1. Check for errors
npm run type-check
npm run lint

# 2. Commit your work
git add .
git commit -m "feat/fix: description of changes"

# 3. Push to GitHub
git push
```

### Before Going on Leave
```bash
# Ensure all work is pushed
git status              # Should show "nothing to commit"
git push                # Confirm pushed
```

---

## 🔄 Git Workflow

### Git Basics

| Command | What it does | Where |
|---------|--------------|-------|
| `git add` | Stage files (select what to save) | Local |
| `git commit` | Save changes to your local machine | Local |
| `git push` | Upload commits to GitHub | Remote |

**Flow:**
```
Your code changes
    ↓
git add .         → Stage files (select what to save)
    ↓
git commit        → Save locally (still on your machine)
    ↓
git push          → Upload to GitHub (now others can see)
```

### Staging Files (git add)

```bash
# Add everything (most common - use 90% of the time)
git add .

# Add specific file
git add Login.tsx

# Add specific folder
git add src/components/

# Add multiple files
git add Login.tsx Register.tsx MFA.tsx
```

**Example:** You changed 3 files but only want to commit 2:
```bash
# Only commit finished work
git add Login.tsx Register.tsx
git commit -m "Fix auth pages"
git push

# Dashboard.tsx stays uncommitted (for later)
```

**Check what's staged:**
```bash
git status

# Green = staged (will be committed)
# Red = not staged (won't be committed)
```

### Daily Development

```bash
# Make changes, then:
git add .
git commit -m "Descriptive message"
git push
```

### Commit Message Format

```
<type>: <description>

Types:
- feat:     New feature
- fix:      Bug fix
- docs:     Documentation
- style:    Formatting (no code change)
- refactor: Code restructuring
- test:     Adding tests
- chore:    Maintenance

Examples:
- feat: Add email verification to registration
- fix: Resolve MFA timer not resetting
- docs: Update README with setup instructions
```

---

## 🚀 Release Process

### 1. Update Version
Edit `package.json`:
```json
"version": "1.0.0" → "version": "1.1.0"
```

### 2. Update CHANGELOG
Add new section in `CHANGELOG.md`

### 3. Commit & Tag
```bash
git add .
git commit -m "Release v1.1.0"
git tag v1.1.0
git push
git push origin v1.1.0
```

---

## 🏷️ Git Tags

### What Are Tags?

Tags are snapshots of your code at a specific point. Unlike branches, tags don't change.

| Concept | Changes over time? | Use for |
|---------|-------------------|---------|
| Branch (`main`) | Yes — every push updates it | Active development |
| Tag (`v1.5.0`) | No — always points to same commit | Stable releases |

### Creating Tags

```bash
# Create tag on current commit
git tag v1.0.0

# Push tag to GitHub
git push origin v1.0.0

# Create and push in one flow
git tag v1.0.0 && git push origin v1.0.0
```

### Viewing Tags

```bash
# List all tags
git tag

# Show tag details
git show v1.0.0
```

### Using Tags in Other Projects

```json
// In package.json - specific version
"@massrx/core": "github:massrx/rxadmin#v1.5.0"

// Latest from main (no tag)
"@massrx/core": "github:massrx/rxadmin"
```

### Deleting Tags (if needed)

```bash
# Delete local tag
git tag -d v1.0.0

# Delete remote tag
git push origin --delete v1.0.0
```

### Tag Naming Convention

| Type | Format | Example |
|------|--------|---------|
| Stable release | `vMAJOR.MINOR.PATCH` | `v1.5.0` |
| Pre-release | `vMAJOR.MINOR.PATCH-label` | `v2.0.0-beta` |

### When to Create Tags

- ✅ After finishing a feature set
- ✅ Before major refactoring
- ✅ When other projects need stable dependency
- ❌ Not for every small commit

### Workflow Example

```bash
# 1. Finish your work
git add .
git commit -m "Add MFA improvements"
git push

# 2. Ready to release? Tag it
git tag v1.6.0
git push origin v1.6.0

# 3. Continue working (tag stays frozen)
git add .
git commit -m "Start new feature"
git push

# v1.6.0 still points to MFA commit, not new feature
```

### Reverting to Tagged Version

```bash
# View code at specific tag
git checkout v1.5.0

# Go back to latest
git checkout main
```

### Tags on GitHub

1. Go to repository
2. Click **"Releases"** (right sidebar)
3. See all tags with download options
4. Click **"Source code (zip)"** to download any version

---

## 📌 Versioning

### Semantic Versioning: `MAJOR.MINOR.PATCH`

| Change Type | When to Increment | Example |
|-------------|-------------------|---------|
| PATCH | Bug fixes, small tweaks | 1.0.0 → 1.0.1 |
| MINOR | New features (backward compatible) | 1.0.1 → 1.1.0 |
| MAJOR | Breaking changes | 1.1.0 → 2.0.0 |

---

## 📄 License

UNLICENSED - Private repository

---

## 👥 Team

MassRx Development Team
