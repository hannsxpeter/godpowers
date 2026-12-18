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
- Released 7.5.3 at 2eada2d after merging PR #116. The npm archive matches the package used for live Grok Build 2.0.15 tests. The signature, provenance, README and clean install passed.
- Verified the full brief after a text-only opening, changed-goal guidance on resume and both commit dry-run outcomes. Stop requested verification for a code change and stayed quiet on verified code.

## Next
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- [ ] low: If the OS reuses a dead hook process ID, that session can miss context until the new process exits. Start a fresh session to restore delivery.
