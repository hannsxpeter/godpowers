# Contributing to Godpowers

Thanks for helping. Godpowers 7 is small on purpose, and the most useful
contributions keep it that way: fixes, sharper instructions, better checks, and
evidence about what works.

## Quick start

```bash
git clone https://github.com/hannsxpeter/godpowers.git
cd godpowers
npm ci --ignore-scripts
npm test
```

Use Node.js 18 or newer. The CLI has no production dependencies. The only
direct development dependency is `c8`. Run `node bin/godpowers.js` with a
subcommand to exercise your checkout, even if your shell has an older CLI.

## Before you open a pull request

```bash
npm test
npm run release:check
```

The release check runs lint, coverage, prompt budgets, package checks and
`npm audit --include=dev`. Coverage must reach 90% of lines and 75% of
branches in `lib/`. Use Node 22.12 or later in the 22.x line for the
coverage toolchain. The CLI still supports Node 18.
For documentation changes, check local links and try new commands in a
temporary checkout with a disposable home directory.

`npm run pack:check` checks the manifest and unpacked size, then packs twice
offline with lifecycle scripts disabled. A filename, path, mode, size or
SHA-256 difference fails the pipeline. Temporary archives are removed on
failure as well as success. This measures repeatability in the same checkout
with the same Node, npm, platform and file modes. The public release still
needs the separate integrity check below.

## Ground rules

- **Keep the budget.** `npm run budget` fails when the shared skill passes 1,500
  tokens, a command or agent passes 800, all skills and agents together pass
  8,000, or the per-session load passes 1,200. If an instruction does not
  change what a strong model does, leave it out.
- **Prefer a check to an instruction.** If a rule can be enforced by the CLI,
  lint, or a hook, write the code and a test instead of more prose.
- **New commands and agents need a strong case.** Show what a current model
  gets wrong without it, ideally with an A/B run (`docs/ab-eval.md`). Adding a
  skill means a folder under `skills/` with a `SKILL.md`, a row in the README
  command table, and updates to `test/package.test.js` and `scripts/check-pack.js`.
- **No production dependencies.**
- **Write plainly.** Short sentences, named actors, real file paths. No em
  dashes, en dashes, or emoji anywhere in the repository.

## Tests

Tests use `node:test`. Fixtures that use Git or install host files run in
temporary repositories and home directories. Add a regression test for a
behavior fix.

## Commit messages

Conventional commits: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
Say what changed and why in the body when it is not obvious.

## Releasing

1. Update the version in `package.json`, both root version fields in
   `package-lock.json`, `.claude-plugin/plugin.json` and
   `.claude-plugin/marketplace.json`, the README release badge and link,
   the tagged installation example in `docs/reference.md` and the rollback
   example below.
   Move the release notes from `[Unreleased]` to their dated CHANGELOG entry.
2. Record `npm test` with `node bin/godpowers.js verify "npm test"` and run
   `npm run release:check`. Run `node bin/godpowers.js gate ship` before
   tagging. Check the [risk tier](docs/reference.md#risk-tiers) it reports.
3. Commit and push `main`. Confirm CI passed on the commit to tag and
   save `node bin/godpowers.js verdict` for the release notes.
4. Run `git tag v<version> && git push origin v<version>` on that commit.
   The publish workflow checks the tag against `package.json` and `main`, runs
   the release check again, and publishes with provenance on a fresh runner.
   Only that runner receives the GitHub OIDC permission. It uses the exact
   tagged commit, skips lifecycle scripts and installs no development tools. Never run
   `npm publish` by hand.
5. Confirm `npm view @hxp-tools/godpowers@latest version` matches the tag
   and smoke-test a clean install. Create the GitHub release with
   `gh release create v<version> --verify-tag --notes-file <file>` using
   the CHANGELOG entry and `godpowers verdict`.

### Recover a failed publish

Check the failed step in [Publish to npm](https://github.com/hannsxpeter/godpowers/actions/workflows/publish.yml).
If the registry rejected the workflow with `ENEEDAUTH`, check the
[package settings](https://www.npmjs.com/package/@hxp-tools/godpowers/access).
The trusted publisher must match GitHub Actions, repository
`hannsxpeter/godpowers`, workflow `publish.yml`, no environment and
direct publishing enabled. The workflow uses OIDC only.
Complete npm's security challenge and confirm the saved connection appears
on the package page. Signing in alone does not authorize GitHub Actions.

Check `npm view @hxp-tools/godpowers versions --json --prefer-online`.
If the version is absent and the cause is fixed, rerun the failed job on
the original tag. If the version is present, verify the artifact before
creating the GitHub release. Keep the tag in place in both cases.

### Verify the published package

From a checkout of the release you want to verify, compare
`gitHead` with the tag's commit and `dist.integrity` with the package
packed from a clean checkout using the publish job's Node and npm versions.
Local file permissions can change the archive digest. Use a fresh checkout
with the default file modes when comparing archives.
Test the public package in a fresh directory with an empty npm cache.
`npm audit signatures` verifies the registry signature and provenance.
If the registry lists the version but the archive is still unavailable,
retry the clean install before creating the GitHub release.

```bash
(
  set -eu
  version=$(node -p "require('./package.json').version")
  git rev-parse "v${version}^{commit}"
  npm view "@hxp-tools/godpowers@$version" version gitHead dist.integrity dist.attestations.url --json
  npm view @hxp-tools/godpowers@latest version --prefer-online
  dir=$(mktemp -d)
  cd -P "$dir"
  printf '%s\n' '{"name":"godpowers-smoke","private":true}' > package.json
  npm install --cache "$PWD/.npm-cache" --ignore-scripts --no-audit --no-fund "@hxp-tools/godpowers@$version"
  installed=$(./node_modules/.bin/godpowers --version)
  test "$installed" = "$version"
  npm audit signatures --cache "$PWD/.npm-cache"
  printf 'Verified Godpowers %s in %s\n' "$installed" "$PWD"
)
```

### Roll back global installations

Back up settings, custom agents and hooks first. Set `from` to the
installed version and `to` to the release you want to restore. Keep only
the flags for the hosts you use. This example rolls back from 7.9.0 to 7.8.1.

```bash
from=7.9.0
to=7.8.1
npx -y "@hxp-tools/godpowers@$from" --claude --codex --grok-build --antigravity --global --uninstall
npx -y "@hxp-tools/godpowers@$to" --claude --codex --grok-build --antigravity --global
npx -y "@hxp-tools/godpowers@$to" doctor
```

If you installed the npm CLI globally, also run
`npm install -g --ignore-scripts "@hxp-tools/godpowers@$to"`.
For Devin, use `--windsurf` in both commands, because 7.8.1 has no `--devin`
flag. The 7.8.1 files for Devin and Antigravity are in their older folders,
which the current tools may not load.
Restore any custom agent settings and recheck local hooks and CLI scripts.
Keep the CLI and installed skills on the same version. Council and linked
work features require 7.7 or later. A ledger with a Council round whose
participant shares a provider or model with a builder requires 7.8 or later.

Keep published versions and tags intact. Release a fix as a new version.

## Dependencies and security advisories

Dependabot is enabled. Merge its pull requests rather than adding npm
`overrides`, unless the patched version is outside every declared range.

`test-exclude@8.0.0` requires `glob` 13 and `minimatch` 10. Fixes for
the dependency advisories require `glob` 14.0.6 or later and `minimatch` 11.0.8
or later. The `overrides` in `package.json` set 14.0.9 and 11.0.14 as the
minimums, only for that version of `test-exclude`.
When updating `c8`, check `npm ls glob minimatch`, remove the overrides
if the resolved dependencies are patched, and run `npm run release:check`.

## Getting help and reporting bugs

| What you have | Where it goes |
| --- | --- |
| Something is broken | A GitHub issue |
| An idea for a feature | A GitHub issue with the feature-request template |
| A question | GitHub Discussions |
| A security vulnerability | **Not an issue.** See [SECURITY.md](SECURITY.md) for private reporting. |

Two commands answer many questions on their own, and their output makes an
issue much faster to handle: `npx @hxp-tools/godpowers doctor` (what is installed where,
hooks, 6.x leftovers) and `npx @hxp-tools/godpowers status` (what Godpowers believes about
the current project). Include their output, what you ran, and what happened.

This is a small project maintained on a best-effort basis. Issues are triaged
by severity and impact, not arrival order.

## License

By contributing you agree that your contributions are licensed under the MIT
License.
