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
- Released 7.5.0 at eadb785 after merging PR #111. Verified the public npm archive byte for byte against the tag, its signature and provenance, and a clean install.
- The T3 installer set up Claude Code and Codex in a disposable home. A live T3 Codex thread recognized a resolved wait and a missing regression test without changing files.
- The GitHub README now illustrates the full workflow with an order export. These images were added after the 7.5.0 tag.

## Next
- Check UserPromptSubmit trust in Codex. Run a live Grok Build commit dry run in a trusted test folder when included usage is available.

## Risks
- none
