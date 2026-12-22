---
godpowers: 7
project: godpowers
stage: ship
verify: npm test
risk: lib/cli.js, lib/evidence.js, lib/gate.js, lib/install.js, lib/risk.js, lib/status.js
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-22
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Preparing 7.8.0, which lets a fresh reviewer share a provider and model with the builders.
- Released 7.7.2 from 6ca37a0 with the Council ledger dash fix. A clean tag build matched the public npm archive byte for byte. The registry signature, build provenance and fresh install passed.
- Updated the global CLI and the Claude Code and Codex runtimes to 7.7.2. Verified eight commands and four agents across all 14 existing host profiles. Claude Code and Codex retain their hook registrations and agent presets.
- PR #120 delivered linked requirements, project memory, impact analysis, durable handoffs, optional Councils and package repeatability. The [implementation plan](PLAN.md) records the checks and review history.
- A [live trial](../docs/behavior-eval.md#live-godpowers-770-trial-in-codex-and-claude-code) exercised all four roles across Codex and Claude Code. Both review and audit paths rejected incomplete or stale evidence and passed on the corrected tree.

## Next
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- [x] high: Verified identical requirements and links for LF and CRLF plans.
- [x] high: A stale or incomplete Council must not satisfy a requested review or audit.
- [x] medium: Keep untrusted project links and handoff data bounded and inert.
