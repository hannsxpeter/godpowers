---
godpowers: 7
project: godpowers
stage: review
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-17
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Grok Build and Claude Code share a Bash hook that recognizes both terminal event formats. The installer keeps the original paths and supports both names.
- Claude Code blocked a commit dry run with invalid state and allowed it after the correction. Grok Build registered all four hooks without warnings. Replaying its terminal events through the registered command passed.
- Merged PR #110. Preparing Godpowers 7.4.4 for npm and the four global installations.

## Next
- Verify the release, publish from the tag and check the installed hosts.
- For a live Grok Build check, run the commit dry run in a trusted test folder when included usage is available.

## Risks
- none
