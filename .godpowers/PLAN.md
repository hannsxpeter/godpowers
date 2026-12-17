# Godpowers 7.4.0

## Goal
Ship read-only catch-up and per-turn drift notices to Claude Code and Codex.

## Requirements
- R1. Treat the recorded next step as context. Done when: a handoff identifies older notes and separates current evidence from earlier checks.
- R2. Keep routine turns quiet. Done when: each host flags changed refs or project notes once without changing the Stop baseline.
- R3. Release one matching package. Done when: the tag, npm version, plugin manifests and installed runtimes agree.

## Slices
- [x] 1. (behavior) Read-only handoffs and catch-up in PR #106. Verified by `test/handoff.test.js` and the CSV case in `docs/behavior-eval.md`.
- [x] 2. (behavior) Turn observations and registration in PR #106. Verified by `test/turn.test.js` and `test/install.test.js`.
- [ ] 3. (behavior) Publish and verify 7.4.0 using the release steps in CONTRIBUTING.md.
