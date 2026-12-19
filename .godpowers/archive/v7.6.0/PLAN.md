# Agent collaboration

## Goal
Carry a change through planning, implementation, independent review and security audit with current evidence.

## Requirements
- R1. Every delegating skill names an installed role and a fallback that respects local policy. Done when: The installed skill tests pass for both primary hosts.
- R2. A review identifies every distinct builder and an independent reviewer. An audit identifies its auditor. Done when: The CLI rejects incomplete and same-provider passes.
- R3. The same risk tier drives review, hardening and release. A security fix requires fresh evidence. Done when: Both the handoff and gate block stale review.
- R4. Check host presets against the roster and use a compliant fallback. Offline and live trials exercise all four roles. Done when: A real correction passes the final gate.
- R5. Block an explicit security failure on the current code at every tier. Done when: gate and handoff both block the failed fixture and accept a fresh audit.
- R6. Run the four registered roles with the installed CLI. Done when: the CLI enforces builder independence and the read-only Claude presets have no shell or write tools after sync.

## Slices
- [x] 1. (behavior) Check role identities at recording and when matching evidence.
- [x] 2. (behavior) Connect the skills, host presets and completion checks.
- [x] 3. (behavior) Test the four roles on a public profile projection and its correction.
- [x] 4. (behavior) Align the ship gate and failed security evidence.
- [x] 5. (behavior) Remove shell access from the three read-only Claude roles and provide original runner output.
- [x] 6. (behavior) Install the checked package and verify the synced roles on an isolated change.
- [x] 7. (behavior) Publish the verified 7.6.0 CLI, Claude Code plugin and skills from one commit.
- [x] 8. (behavior) Compare the public archive with the tag, install cleanly and repeat the four-role handoff with synced presets.
