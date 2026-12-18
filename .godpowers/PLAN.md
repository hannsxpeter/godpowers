# Godpowers 7.5

## Goal
Keep reviews tied to the files a reviewer saw and make handoffs clear across tools.

## Requirements
- R1. Reject stale reviews and audits. Done when: an edit at the same HEAD prevents a delayed pass from covering the new contents.
- R2. Name meaningful changes between turns. Done when: a date-only change is silent, a new critical risk gets a specific warning, and prompts and note contents stay private.
- R3. Explain stopped work. Done when: text and JSON handoffs distinguish recorded constraints from derived outcomes without granting permission.
- R4. Learn from repeated corrections. Done when: readers can identify a recurring observation by scope and propose a check or an append-only decision without changing policy.
- R5. Support T3 Code. Done when: a disposable setup finds the skills through Claude Code and Codex and preserves provider and T3 settings.
- R6. Publish 7.5.0. Done when: CI passes on main, the tag and npm package agree, a clean install works, and the GitHub release is public.

## Slices
- [x] 1. (behavior) Bind review and security passes to a captured fingerprint.
- [x] 2. (behavior) Refine the prompt hook and handoff report.
- [x] 3. (behavior) Surface recurring review corrections.
- [x] 4. (behavior) Install for T3 Code through the selected providers.
- [ ] 5. (behavior) Verify, review, merge, publish and check the public artifact.
