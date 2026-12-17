<p align="center">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/hero.svg" alt="Godpowers. Eight powers, one boss, no done without evidence." width="100%">
</p>

[![npm version](https://img.shields.io/npm/v/%40hxp-tools%2Fgodpowers?label=npm&color=cb3837)](https://www.npmjs.com/package/@hxp-tools/godpowers)
[![GitHub release](https://img.shields.io/github/v/release/hannsxpeter/godpowers?label=release)](https://github.com/hannsxpeter/godpowers/releases/latest)
[![CI on main](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Godpowers keeps project notes in Git so Claude Code and Codex can resume
work across sessions. It flags stale handoffs and shows which checks still
apply after the code changes.

## Install

Run these commands with Node.js 18 or later to install or update both hosts.

```bash
npx -y @hxp-tools/godpowers@latest --claude --codex --global
npx -y @hxp-tools/godpowers@latest doctor
```

Omit either host flag for one host. Review new hooks with `/hooks` in Codex.
Start with `/god-init` in a new project or `/god` to continue.
See [installation options](docs/reference.md#installation) for local
installs, plugin requirements and host paths.

**7.4.2** corrects the setup and executor examples. Rerun the installer
to refresh host copies, even if you already updated the global CLI.
If you enabled a [per-edit hook](docs/reference.md#per-edit-feedback-hook)
before 7.4.1, update it to pass the reviewed template with `--expect`.

For the terminal examples, install the CLI with `npm install -g @hxp-tools/godpowers`
or replace `godpowers` with `npx -y @hxp-tools/godpowers@7`.

## Picking up work

- `/god-status Catch me up on the CSV fix` reads commits, edits, checks and available PRs.
- `godpowers status --handoff` compares saved notes with the checkout. Add `--json` for scripts.
- `/god Take over the CSV fix` updates the plan and resumes work.

On macOS and Linux, Codex and Claude Code [flag changes between turns](docs/reference.md#changes-between-turns)
to branches, commits, local target refs and project notes.

## The quest map

<p align="center">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/quest-map.svg" alt="Quest map: init, plan, build, review, harden, then the ship gate as the final boss." width="100%">
</p>

`/god` chooses the steps a task needs. It ships only when asked.

## Your powers

| Power | What it does |
| --- | --- |
| `/god` | Choose the next step or pursue a goal |
| `/god-init` | Set up a project or migrate from 6.x |
| `/god-plan` | Write a plan with testable requirements |
| `/god-build` | Implement changes test-first |
| `/god-review` | Review in a fresh context |
| `/god-harden` | Check trust boundaries, dependencies and secrets |
| `/god-ship` | Check the release gate, ship and verify |
| `/god-status` | Report progress or prepare a handoff |

Four optional agents support planning, implementation, review and security.
About 600 tokens of instructions load per session.

## Verify a change

Review the command and the scripts it runs. If your project uses `npm test`,
record a result with `godpowers verify "npm test"`. For a configured fast
check, pass the exact reviewed template, including any placeholder, as in
`godpowers fast --expect 'eslint {files}'`.

The CLI binds the result to tracked and untracked files. Ignored files and
`.godpowers/` stay outside the fingerprint.

## The ship gate

`godpowers gate ship` checks evidence against the [base release](docs/reference.md#gates).

| Risk | Required evidence on current code |
| --- | --- |
| Low, including documentation-only changes | Passing project check |
| Normal | Passing check and independent review |
| High, including authentication and deployment changes | Passing check, review and security assessment |

An open critical risk blocks shipping. Without a tag or explicit `--base`,
the tier is high. See [gate rules](docs/reference.md#gates) for exceptions.

## Project files

Commit `.godpowers/` with the project. It holds `STATE.md` for progress
and risks, optional `PLAN.md`, append-only `DECISIONS.md` and the
`evidence.jsonl` ledger. Use the CLI to add evidence.

## CLI at a glance

```text
godpowers init --verify "npm test"
godpowers status --handoff
godpowers verify "npm test"
godpowers gate ship
godpowers verdict
godpowers lint
godpowers doctor
godpowers budget
godpowers migrate --dry-run
godpowers clean --dry-run
```

Use `godpowers record` after a review, security check or release.
See the [CLI reference](docs/reference.md#cli) for flags and examples.

## Compare versions

Preview the six [behavioral comparisons](docs/behavior-eval.md) offline
with `npm run eval:behavior`. Use the [A/B harness](docs/ab-eval.md) to
compare runs with and without Godpowers on your backlog.

## Limits

- `verify` records a command result. Review, security and ship records are
  self-reported. Recomputing all digests can hide ledger edits.
- **Godpowers has no recorded production users.**
- The [published comparison](docs/behavior-eval.md#first-isolated-comparison)
  covers six small cases on an earlier candidate. It did not measure
  production performance or the prompt hook.

## More

- [Architecture](ARCHITECTURE.md)
- [Reference](docs/reference.md)
- [How Godpowers compares with tstack, gstack, pstack and mstack](docs/stack-comparison.md)
- [Migrating from 6.x](docs/migrating-from-6.md)
- [Contributing and getting help](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [Inspiration](INSPIRATION.md)

MIT licensed.
