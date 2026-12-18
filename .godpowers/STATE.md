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
- Released 7.4.4 on npm and GitHub at a6af275 after merging PR #110. The public archive and signed provenance match the tag.
- Verified all nine skills and four agents on Codex, Claude Code, Grok Build and Antigravity. Claude Code blocked the invalid commit dry run and allowed the valid one. Grok Build loaded all four hooks without warnings and passed terminal event replay.

## Next
- Check UserPromptSubmit trust in Codex. Run a live Grok Build commit dry run in a trusted test folder when included usage is available.

## Risks
- none
