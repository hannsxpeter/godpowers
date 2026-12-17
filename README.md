<p align="center">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/hero.svg" alt="Godpowers. Eight powers, one boss, no done without evidence." width="100%">
</p>

[![npm](https://img.shields.io/npm/v/@hxp-tools/godpowers)](https://www.npmjs.com/package/@hxp-tools/godpowers)
[![CI](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml/badge.svg)](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Godpowers keeps project notes in Git and ties checks to the code they
verified. Claude Code and Codex hooks flag changes between turns and ask
for missing checks before the agent stops.

## Install

Use Node.js 18 or later. Omit either host flag for a single host.

```bash
npm view @hxp-tools/godpowers@latest version
npx -y @hxp-tools/godpowers@latest --claude --codex --global
npx -y @hxp-tools/godpowers@latest doctor
```

Open `/hooks` in Codex to review new hooks. Run `/god-init` in a new
project or `/god` to continue. Choose `--local` for one project. The Claude
Code plugin and local hooks require Claude Code 2.1.139 or later.
See [installation](docs/reference.md#installation) and [upgrades](docs/migrating-from-6.md#1-reinstall).

**Upgrading to 7.4.1** requires explicit commands. For example, use
`godpowers verify "npm test"` or `godpowers fast --expect 'eslint {files}'`.
Review your project's commands and scripts before using them. Update any
[per-edit hook](docs/reference.md#per-edit-feedback-hook) too.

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

## Evidence

The CLI records checks in `.godpowers/evidence.jsonl`. Each record applies
only to the fingerprint of the tracked and untracked project files. Ignored
files and `.godpowers/` stay outside the fingerprint.

## The ship gate

`godpowers gate ship` checks evidence against the [base release](docs/reference.md#gates).

| Risk | Required evidence on current code |
| --- | --- |
| Low, including documentation-only changes | Passing project check |
| Normal | Passing check and independent review |
| High, including authentication and deployment changes | Passing check, review and security assessment |

An open critical risk always blocks shipping. Without a tag or explicit
`--base`, the tier is high. See the [gate rules](docs/reference.md#gates)
for waivers and risk overrides.

**During development** the Stop hook asks for missing verification. The
commit hook checks direct commits and simple Git aliases for lint errors.
Stop checks the notes again after HEAD moves, even when a wrapper hides
the command.

## Your save file

Commit `.godpowers/` with the project. It holds `STATE.md` for progress
and risks, optional `PLAN.md`, append-only `DECISIONS.md` and the evidence
ledger. Use the CLI to add evidence.

## CLI at a glance

Use `npx -y @hxp-tools/godpowers@7 <cmd>` or put the CLI on your PATH with
`npm install -g @hxp-tools/godpowers`. Host installations have their own copy.

```text
godpowers init --verify "npm test"
godpowers status --handoff
godpowers verify "npm test"
godpowers record review|harden|ship --pass|--fail --summary "<text>"
godpowers gate ship
godpowers verdict
godpowers lint
godpowers doctor
godpowers budget
godpowers migrate --dry-run
godpowers clean --dry-run
```

The [reference](docs/reference.md#cli) covers all commands and options.

## Compare versions

Preview the six [behavioral comparisons](docs/behavior-eval.md) offline
with `npm run eval:behavior`. Use the [A/B harness](docs/ab-eval.md) to
compare runs with and without Godpowers on your backlog.

## Limits

- Only `verify` runs a command. Review, security and ship records attest
  to work the agent reports. Recomputing all digests can hide ledger edits.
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
