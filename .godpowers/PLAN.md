# Godpowers 7.5.3

## Goal
Give Grok Build the project brief and changed-field reminders while preserving commit checks and verification.

## Requirements
- R1. Deliver context once. Done when: Grok can report a hidden project name and the guidance for an edited field, including on resume.
- R2. Preserve the gates. Done when: a valid commit dry run reaches Git, an invalid one is denied and Stop requests verification for untested code.
- R3. Release 7.5.3. Done when: the reviewed tag matches the npm archive and a clean install passes the smoke test.

## Slices
- [x] 1. (behavior) Relay context in Grok Build and exercise all four hooks in a trusted test repository.
- [x] 2. (behavior) Publish the verified release and check the npm package.
