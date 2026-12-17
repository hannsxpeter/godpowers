# Contributing to Godpowers

Thanks for helping. Godpowers 7 is small on purpose, and the most useful
contributions keep it that way: fixes, sharper instructions, better checks, and
evidence about what works.

## Quick start

```bash
git clone https://github.com/hannsxpeter/godpowers.git
cd godpowers
npm ci
npm test
```

Node.js 18 or newer. There are no production dependencies; `c8` is the only
dev dependency.

## Before you open a pull request

```bash
npm run lint        # JavaScript parses; no em dashes, en dashes, or emoji
npm test            # every test/*.test.js suite
npm run coverage    # 90% lines and 75% branches on lib/
npm run budget      # prompt size of skills and agents
npm run pack:check  # the npm package contains what an install needs
```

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
  powers table, and updates to `test/package.test.js` and `scripts/check-pack.js`.
- **No production dependencies.**
- **Write plainly.** Short sentences, named actors, real file paths. No em
  dashes, en dashes, or emoji anywhere in the repository.

## Tests

Tests use `node:test` and run against temporary git repositories and a
temporary HOME, never your real configuration. Each module in `lib/` has a
suite. Add a regression test with every fix.

## Commit messages

Conventional commits: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
Say what changed and why in the body when it is not obvious.

## Releasing

1. Update the version in `package.json`, both root version fields in
   `package-lock.json`, `.claude-plugin/plugin.json` and
   `.claude-plugin/marketplace.json`. Move the release notes from
   `[Unreleased]` to their dated CHANGELOG entry.
2. Record `npm test` with `godpowers verify "npm test"` and run
   `npm run release:check`. `godpowers gate ship` checks the tier of the
   change since the last tag (low: a check; normal: also a review; high: also
   a security record), so run it before tagging.
3. Commit and push `main`.
4. Tag and push the tag: `git tag v<version> && git push origin v<version>`.
   The publish workflow checks the tag against `package.json` and `main`, runs
   the release check again, and publishes with provenance. Never run
   `npm publish` by hand.
5. Confirm `npm view @hxp-tools/godpowers@latest version` matches the tag
   and smoke-test a clean install. Create the GitHub release with
   `gh release create v<version> --verify-tag --notes-file <file>` using
   the CHANGELOG entry and `godpowers verdict`.

For npm trusted publishing, configure `@hxp-tools/godpowers` for GitHub
Actions, repository `hannsxpeter/godpowers`, workflow `publish.yml`, no
environment and direct publishing enabled. Leave the `NPM_TOKEN` repository
secret unset. The workflow also supports a granular publish token if one
is configured. If authentication fails, check the package permissions,
confirm the version is absent from npm and rerun the failed job on the
original tag.

To roll back a host installation, back up the settings and remove the
current hooks with the current installer before installing the previous
version. The 7.3.0 installer cannot remove the new prompt hook.

#### Roll back both global hosts from 7.4.0

```bash
npx -y @hxp-tools/godpowers@7.4.0 --claude --codex --global --uninstall
npx -y @hxp-tools/godpowers@7.3.0 --claude --codex --global
npx -y @hxp-tools/godpowers@7.3.0 doctor
```

Keep published versions and tags intact. Release a fix as a new version.

## Dependencies and security advisories

Dependabot is enabled. Merge its pull requests rather than adding npm
`overrides`, unless the patched version is outside every declared range.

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
