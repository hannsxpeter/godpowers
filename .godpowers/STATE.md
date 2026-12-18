---
godpowers: 7
project: godpowers
stage: ship
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-18
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Verified all four hooks in a trusted Grok Build 2.0.15 repository. The model reported an unseen project name and the exact reminder for a changed goal.
- Confirmed the invalid commit dry run never reached Git. Stop requested verification once and stayed quiet after a passing check.
- The Stop fallback limits project context to the stage and fixed reminders. A later hook can recover a lock left by an interrupted process.

## Next
- Publish 7.5.3 from the verified main commit and check the public npm archive.

## Risks
- [ ] low: If the OS reuses a dead hook process ID, that session can miss context until the new process exits. Start a fresh session to restore delivery.
