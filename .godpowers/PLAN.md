# Godpowers 7.4.2

## Goal
Ship the corrected command examples and preserve both paths of the historical ledger.

## Requirements
- R1. Preserve all evidence. Done when: Both paths validate and reconstruct the original ledger byte for byte, with no active warnings.
- R2. Refresh the README and repository metadata. Done when: Versions agree and the examples work from the packed CLI.
- R3. Publish and verify the release. Done when: The registry, archive and release agree with the tag and no work branches or PRs remain.

## Slices
- [x] 1. (refactor) Archive the older evidence path and validate both histories.
- [x] 2. (behavior) Check release metadata, installation and corrected commands.
- [ ] 3. (behavior) Publish 7.4.2 and verify repository cleanup.
