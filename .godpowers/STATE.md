---
godpowers: 7
project: godpowers
stage: done
verify: npm test
risk: lib/cli.js, lib/evidence.js, lib/gate.js, lib/install.js, lib/risk.js, lib/status.js
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-18
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Released 7.6.0 from ea288b4 after merging PR #118. The public npm archive matched a clean build of the tag byte for byte. Its signature and provenance passed.
- The CLI, Claude Code plugin and nine skills passed clean installation checks. Claude Code and Codex each found all four agents. The synced presets remained unchanged.
- In the live trial the auditor rejected an expanded input contract. The same executor fixed it. All 11 tests and 19 probes passed, stale approvals were rejected, and fresh review and audit cleared the gate.
- Verified all four hooks again on the installed Mac runtime. The resumed session recovered after the lock owner died while another process had the recorded PID. Live commit dry runs covered both allow and deny, and Stop cleared after verification.

## Next
- If the CSV handoff test again reports unknown parent instead of stale state, capture the Git lookup result. The isolated checks, full rerun and release CI passed.
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- none
