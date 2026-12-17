---
godpowers: 7
project: godpowers
stage: done
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-17
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Godpowers 7.4.0 shipped from v7.4.0 at 979980f. Its npm signature, provenance and package contents were verified.
- PR #105 updated cross-spawn. The follow-up covers the rest of the coverage dependencies, publishing permissions, installer paths and hook storage. These changes are unreleased.

## Next
- Before the next release, check whether test-exclude supports the patched glob and minimatch versions directly and remove the scoped overrides when it does.

## Risks
- [ ] low: Native Windows quoting and ACL behavior and older Claude Code hook formats remain untested.
- [ ] low: The session-start snapshot takes about 5 seconds on repositories with 120,000 files.
- [ ] low: The commit hook recognizes common Git invocations. Wrappers or aliases can bypass the reminder.
- [ ] low: Unsafe or unavailable temporary storage can prevent session reminders. Hooks fail open by design.
- [ ] medium: Project checks and Git clean filters run with the caller's permissions. Inspect commands and scripts in unfamiliar checkouts. The host controls execution permissions.
