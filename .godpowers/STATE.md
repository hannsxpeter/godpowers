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
- Implemented project memory, linked requirements, impact analysis, durable handoffs, optional review and audit Councils, and package repeatability with eight commands and four agents.
- All 595 tests passed twice on the final tree. Independent review and security audit passed. The 48 linked tests cover R1 through R8. The installed-host restart and deep discussion tests use scripted responses.
- If lint reports an unreadable ledger during a concurrent write, let the writer finish and retry lint. Investigate any persistent error before proceeding.
- Reproduced the CSV handoff failure by delaying the previous commit lookup by 450 ms. Git timed out at 250 ms. The spawned test now uses the same five-second allowance as the handoff suite. Six delayed reruns passed with the original assertions.
- OpenCode loaded all four roles from 7.6.0. The planner's example reached the executor's tests. With one provider enabled, the reviewer and auditor passed the evidence to independent Codex sessions.
- Released 7.6.0 from ea288b4 after merging PR #118. The public npm archive matched a clean build of the tag byte for byte. Its signature and provenance passed.
- The CLI, Claude Code plugin and nine skills passed clean installation checks. Claude Code and Codex each found all four agents. The synced presets remained unchanged.
- In the live trial the auditor rejected an expanded input contract. The same executor fixed it. All 11 tests and 19 probes passed, stale approvals were rejected, and fresh review and audit cleared the gate.
- Verified all four hooks again on the installed Mac runtime. The resumed session recovered after the lock owner died while another process had the recorded PID. Live commit dry runs covered both allow and deny, and Stop cleared after verification.

## Next
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- [x] high: A stale or incomplete Council must not satisfy a requested review or audit.
- [x] medium: Keep untrusted project links and handoff data bounded and inert.
