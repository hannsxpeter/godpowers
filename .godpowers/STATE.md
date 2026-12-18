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
- In a clean home, OpenCode 2.3.2 loaded none of the nine skills or four agents installed by 7.5.1. The old doctor counted all thirteen files.
- Native discovery found all nine skills and four agents after a clean global, XDG or local install and after upgrading the 7.5.1 profile.
- Checked global and local upgrades from each prior 7.x release. Independent review, security checks and the release suite passed.

## Next
- Publish 7.5.2 from the verified main commit and check the npm archive in OpenCode.
- Run a live Grok Build commit dry run in a trusted test folder when included usage is available.

## Risks
- none
