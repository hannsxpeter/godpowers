---
godpowers: 7
project: godpowers
stage: ship
verify: npm test
fast: node scripts/check-text.js
docs: README.md, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, SECURITY.md, INSPIRATION.md, CODE_OF_CONDUCT.md, docs/**
updated: 2026-12-17
---
# godpowers

## Goal
Keep Godpowers a small, verified core: durable project state, checks bound to exact code, an independent reviewer, and gates enforced by hooks in Claude Code and Codex.

## Now
- PR #106 merged as 4a8d506. Tag v7.4.0 points to 979980f. The package built from that tag passed hook checks on Claude Code and Codex.
- GitHub Actions run 50100541983 passed verification and stopped at npm with ENEEDAUTH. The registry still lists 7.3.0.
- The comparison in docs/behavior-eval.md predates the new prompt hook.

## Next
- Confirm the npm trusted publisher for @hxp-tools/godpowers per CONTRIBUTING.md. If 7.4.0 is still absent, rerun the failed job at https://github.com/hannsxpeter/godpowers/actions/runs/50100541983 on the existing tag.
- Verify latest, test a clean install, then publish the GitHub release with the 7.4.0 changelog and verdict from 979980f.

## Risks
- [ ] low: Windows behavior (process-tree kill, argument quoting) is untested
- [ ] low: the session-start snapshot takes about 5 seconds on repositories with 120,000 files
- [ ] low: the publish job installs npm@11 unpinned and runs dev-dependency install scripts while holding id-token: write, .github/workflows/publish.yml
- [ ] medium: a --local install follows symlinked .claude/, .codex/, or skills folders shipped by the repository and writes or prunes outside the project, lib/install.js copySkills, copyAgents, pruneOwned
- [ ] medium: hook commands and installed skill text wrap the CLI path in plain double quotes, so a directory name with $() or a double quote runs in the shell, lib/install.js hookCommand, installedCli
- [ ] medium: on multi-user Linux the session files live in a shared os.tmpdir() folder whose owner and mode are not checked, so another user could switch off the stop gate, lib/hooks.js
- [ ] low: 7.0.1 security pass backlog: runtime copy file modes follow umask, an empty or relative HOME gives relative hook paths, git honors core.fsmonitor from a copied repo's .git/config, the commit gate matches only plain `git commit`
- [ ] medium: the development coverage toolchain has open dependency advisories, including cross-spawn on Windows. Check Dependabot PR #105 and rerun `npm audit`. The published CLI has no runtime dependencies.
- [ ] medium: a repository-declared verify or fast command runs when the agent calls the CLI, with no Godpowers trust step; the host permission prompt is the trust step and fast prints the command, skills/godpowers/SKILL.md, lib/fast.js
