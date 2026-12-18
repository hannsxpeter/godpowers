# Godpowers 7.5.2

## Goal
Make all nine skills and four agents available in a standalone OpenCode install.

## Requirements
- R1. Support native discovery. Done when: OpenCode lists the nine skills and four subagents in clean global, XDG and project profiles.
- R2. Migrate safely. Done when: upgrades and removal preserve custom content and avoid symlinks, and doctor detects the old layout.
- R3. Publish 7.5.2. Done when: the reviewed tag matches npm, and OpenCode loads the public package.

## Slices
- [x] 1. (behavior) Install and diagnose standalone OpenCode skills and agents.
- [ ] 2. (behavior) Verify migration and native discovery, then publish and check the public package.
