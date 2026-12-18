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
- Integrated 7.5.0 review fingerprints, field-specific reminders, handoff outcomes, recurring corrections and T3 Code support.
- The declared check and independent review and security audit passed. A live T3 Codex thread recognized a resolved wait and a missing regression test.

## Next
- Confirm pull request and main CI, publish from the verified main commit, then verify the public package and GitHub release.
- Check UserPromptSubmit trust in Codex. Run a live Grok Build commit dry run in a trusted test folder when included usage is available.

## Risks
- none
