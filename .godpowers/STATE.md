---
godpowers: 7
project: godpowers
stage: done
verify: npm test
risk: lib/cli.js, lib/evidence.js, lib/gate.js, lib/install.js, lib/risk.js, lib/status.js
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-19
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Released 7.7.1 from 6653a87 with the documentation cleanup. A clean tag build matched the public npm archive byte for byte. The signature, provenance and fresh install passed.
- Updated the global CLI and all 14 existing local host profiles to 7.7.1. Verified eight commands, four agents, the Claude Code and Codex hook registrations, and the preserved local agent presets.
- PR #120 delivered linked requirements, project memory, impact analysis, durable handoffs, optional Councils and package repeatability. The [implementation plan](PLAN.md) records the checks and review history.
- A [live trial](../docs/behavior-eval.md#live-godpowers-770-trial-in-codex-and-claude-code) exercised all four roles across Codex and Claude Code. Both review and audit paths rejected incomplete or stale evidence and passed on the corrected tree.

## Next
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- [x] high: Verified identical requirements and links for LF and CRLF plans.
- [x] high: A stale or incomplete Council must not satisfy a requested review or audit.
- [x] medium: Keep untrusted project links and handoff data bounded and inert.
