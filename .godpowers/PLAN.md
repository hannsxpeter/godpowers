# Godpowers 7.4.1

## Goal
Resolve the five recorded risks and ship a verified patch to both global hosts.

## Requirements
- R1. A checkout cannot choose the command for bare verify, replace a pinned fast template, or run Git clean filters through snapshots. Done when: Regression fixtures leave helper markers untouched.
- R2. A new session uses one current snapshot. Measure 120,000 files against 3813595 and compare the resulting fingerprints. Done when: The median improves and all fingerprints match.
- R3. The commit reminder recognizes simple Git aliases and catches invalid notes after a hidden commit. Unsafe temporary storage has a private fallback. Done when: Hook tests pass for aliases, hidden commits and unsafe storage.
- R4. Verify old Claude hook upgrades with fixtures and run the installed handlers and session ACL checks on native Windows. Done when: Both host fixtures and Windows CI pass.
- R5. Verify the npm tarball, provenance, GitHub release, CLI and both global host copies against the tag. Done when: The registry and both host installations report 7.4.1.

## Slices
- [x] 1. (behavior) Explicit commands and isolated Git reads.
- [x] 2. (behavior) Snapshot reuse, commit reminders and session recovery.
- [ ] 3. (behavior) Host compatibility, independent review and release checks.
- [ ] 4. (behavior) Publish 7.4.1 and validate Codex and Claude Code.
