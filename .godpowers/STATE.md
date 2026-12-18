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
- Reproduced the stale PID bug on 7.5.3. The new Grok marker bypassed the old lock without touching its owner.
- Stopped a live lock holder and simulated process ID reuse. The next prompt recovered while the unrelated process was still running.
- Verified all four hooks in Grok Build 2.0.15. The full local checks and independent review passed.

## Next
- Publish 7.5.4 from the checked tag and verify the public archive and Mac installation.

## Risks
- none
