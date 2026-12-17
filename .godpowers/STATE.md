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
- Five paired runs on 120,000 tracked files measured median SessionStart at 812 ms on 3813595 and 509 ms on the candidate. All fingerprints matched.

## Next
- Check the release gate and native Windows CI before publishing the approved 7.4.1 tag. Verify the registry artifact and both host copies.

## Risks
- [ ] low: Confirm native Windows quoting and inherited ACLs in CI. Legacy Claude hook migration passes its four-event fixture.
- [x] low: SessionStart now uses a single current snapshot for the baseline and brief.
- [x] low: Direct commit aliases and revision changes trigger lint reminders.
- [x] low: Session data can fall back to private storage outside the checkout.
- [x] medium: Explicit command selection and isolated Git configuration prevent implicit project command and clean filter execution.
