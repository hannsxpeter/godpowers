---
godpowers: 7
project: godpowers
stage: ship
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
- Merged PR #118 at b5e8c66. The 7.6.0 candidate passed 546 tests, the release check, independent review and security audit. All four roles use the same handoff rules.
- The README and upgrade notes cover required reviewer and builder identities. Tests check the release heading, navigation and tag example.
- Released 7.5.4 at 8ca4ce2 after merging PR #117. The npm archive matches the package used for live Grok Build 2.0.15 tests. The signature, provenance, README and clean install passed.
- Verified all four hooks again on the installed Mac runtime. The resumed session recovered after the lock owner died while another process had the recorded PID. Live commit dry runs covered both allow and deny, and Stop cleared after verification.

## Next
- Pass CI on main and publish 7.6.0 from the verified tag. Check provenance, clean installs and the live four-role handoff.
- Recheck native startup and prompt context delivery when Grok Build changes its hook support.

## Risks
- none
