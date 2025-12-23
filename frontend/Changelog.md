# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2024-12-22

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