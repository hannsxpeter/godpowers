---
godpowers: 7
project: godpowers
stage: ship
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-17
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- The 7.4.1 candidate adds explicit check commands, isolated Git reads, private session recovery and revision-based lint reminders.
- Five paired runs on 120,000 tracked files measured median SessionStart at 810 ms on 3813595 and 514 ms on the candidate. All fingerprints matched.

## Next
- After main CI passes, publish the approved 7.4.1 tag and verify the registry artifact and both host copies.

## Risks
- [x] low: Windows CI 50131522628 verified all four events with cmd, Git Bash, PowerShell and Claude argv, plus session ACLs. Legacy Claude migration passed.
- [x] low: SessionStart now uses a single current snapshot for the baseline and brief.
- [x] low: Direct commit aliases and revision changes trigger lint reminders.
- [x] low: Session data can fall back to private storage outside the checkout.
- [x] medium: Explicit command selection and isolated Git configuration prevent implicit project command and clean filter execution.
