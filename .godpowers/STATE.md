---
godpowers: 7
project: godpowers
stage: done
verify: npm test
risk: lib/cli.js, lib/evidence.js, lib/gate.js, lib/install.js, lib/risk.js, lib/status.js
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-23
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- A failed `verify` keeps failing test names from anywhere in TAP or Node spec output, and the CLI help says the lead checks reviewer independence in the host. Not released. The package has 2 bytes left under its size cap.
- Released 7.9.0 from 22f9643 with the Devin and Antigravity installer. The 65 public npm files match the tag. The registry signature, build attestation and fresh install passed. The local CLI and the Claude Code, Codex and Antigravity installs are on 7.9.0.
- The installer supports Devin (formerly Windsurf) and puts Antigravity files where `agy` reads them. The real `devin` and `agy` listed the roles from disposable global and project installs, and `devin` listed the skills. No live subagent run was made.
- Released 7.8.1 from 426022b. It brings the documentation in line with the code and keeps CLI behavior unchanged. The public npm archive is identical to a clean tag build. The registry signature, build attestation and fresh install passed. Private vulnerability reporting is on in GitHub.
- The evaluation scripts can compare any two commits, default to 7.8.0 and label what one change did. This is repository tooling outside the npm package. No live comparison has run with it yet.
- Released 7.8.0 from 801afcd. A fresh reviewer can share a provider and model with the builders. The public npm contents matched a clean tag build. The registry signature, build attestation and fresh install passed.
- Updated the global CLI and the Claude Code and Codex runtimes to 7.8.0. Updated the review wording in the existing host profiles in place. Local hook rules and agent presets are unchanged.
- PR #120 delivered linked requirements, project memory, impact analysis, durable handoffs, optional Councils and package repeatability. The [implementation plan](PLAN.md) records the checks and review history.
- A [live trial](../docs/behavior-eval.md#live-godpowers-770-trial-in-codex-and-claude-code) exercised all four roles across Codex and Claude Code. Both review and audit paths rejected incomplete or stale evidence and passed on the corrected tree.

## Next
- Mask two secret shapes that output tails miss: a token right after a color code, and a URL password with no user name.
- Drop the test number from colored TAP failure lines. A color code before it now leaves "1 - " in the recorded name.
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- [x] high: Verified identical requirements and links for LF and CRLF plans.
- [x] high: A stale or incomplete Council must not satisfy a requested review or audit.
- [x] medium: Keep untrusted project links and handoff data bounded and inert.
