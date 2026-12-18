# Grok Build and Claude Code commit hooks

## Goal
Keep the Git commit check working in Claude Code and Grok Build.

## Requirements
- R1. Fix hook registration. Done when: Grok Build discovers the Bash hook without a compatibility warning and reinstalls preserve other hooks.
- R2. Check both event formats. Done when: Invalid project state blocks direct commits and simple aliases, while valid commits and unrelated commands pass.
- R3. Rename the host. Done when: The installer and doctor show Grok Build and the existing install path and flag still work.

## Slices
- [x] 1. (behavior) Register the portable matcher and check both shell event formats.
- [x] 2. (behavior) Update the host name, install flags and documentation.
- [x] 3. (behavior) Check the installed hooks in a disposable repository.
