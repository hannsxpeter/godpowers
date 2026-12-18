---
godpowers: 7
project: godpowers
stage: done
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-18
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Released 7.5.2 at 416a3a5 after merging PR #115. The npm archive, README, signature and provenance match the tag.
- OpenCode 2.3.2 loaded all nine skills and four subagents from the public package in an isolated home. Checked the prompt bodies and resolved permissions without running a model.
- Global and project upgrades passed for all 12 earlier 7.x releases. Verified rollback to 7.5.1 and reinstall.

## Next
- Run a live Grok Build commit dry run in a trusted test folder when included usage is available.

## Risks
- none
