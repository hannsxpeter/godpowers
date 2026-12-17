---
godpowers: 7
project: godpowers
stage: done
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-17
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- Published 7.4.1 from ac6c2d2 via GitHub Actions run 50132482318. The npm archive matched a clean build of the tag byte for byte. The signature, provenance, fresh install, GitHub release and both global runtimes passed verification.
- Five paired runs on 120,000 tracked files measured median SessionStart at 810 ms on 3813595 and 514 ms on 7.4.1. All fingerprints matched.
- The setup and executor examples on main now include explicit commands. The immutable 7.4.1 package retains the original examples. The release notes explain the correct syntax.

## Next
- Include the prompt corrections in the next release. No release work is pending for 7.4.1.

## Risks
- [x] low: Windows CI 50131522628 verified all four events with cmd, Git Bash, PowerShell and Claude argv, plus session ACLs. Legacy Claude migration passed.
- [x] low: SessionStart now uses a single current snapshot for the baseline and brief.
- [x] low: Direct commit aliases and revision changes trigger lint reminders.
- [x] low: Session data can fall back to private storage outside the checkout.
- [x] medium: Explicit command selection and isolated Git configuration prevent implicit project command and clean filter execution.
