# Godpowers 7.5.4

## Goal
Keep Grok Build context delivery working after an interrupted hook and process ID reuse.

## Requirements
- R1. Recover safely. Done when: a dead owner cannot block later observations and a live or replacement owner keeps its lock.
- R2. Test the integration. Done when: Grok Build receives context after an interrupted hook and the commit and Stop checks pass live.
- R3. Ship 7.5.4. Done when: the npm archive matches the reviewed tag and the Mac runs the verified package with local settings intact.

## Slices
- [x] 1. (behavior) Change Grok turn locking and verify crash recovery and all four hooks.
- [x] 2. (behavior) Publish from the checked tag, update the Mac and verify the installed runtime.
