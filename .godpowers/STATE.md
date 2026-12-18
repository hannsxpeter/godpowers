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
- Released 7.5.1 at e946cc1 after merging PR #113. The npm README matches GitHub, including both illustrations. The CLI, skills, agents and hooks are unchanged from 7.5.0.
- Verified the public archive against the tag, its signature and provenance, and a clean install with both T3 providers. Live T3 threads on Claude Code and Codex read the 7.5.0 handoff without changing the fixture.
- A live Codex session confirmed the trusted UserPromptSubmit hook sent one reminder when the goal changed and stayed quiet on unchanged prompts. Stop completed on all three turns.

## Next
- Run a live Grok Build commit dry run in a trusted test folder when included usage is available.

## Risks
- none
