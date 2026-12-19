![A request moves through planning, coding, review and release.](https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/godpowers.webp)

# Godpowers

[![npm version](https://img.shields.io/npm/v/%40hxp-tools%2Fgodpowers?label=npm&labelColor=101722&color=69edb8)](https://www.npmjs.com/package/@hxp-tools/godpowers)
[![Release 7.6.0](https://img.shields.io/badge/release-v7.6.0-69edb8?labelColor=101722)](https://github.com/hannsxpeter/godpowers/releases/tag/v7.6.0)
[![T3 Code](https://img.shields.io/badge/T3_Code-Claude_%2B_Codex-f2ebdd?labelColor=101722)](#t3-code)
[![CI on main](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-f2ebdd?labelColor=101722)](LICENSE)

**Plan, build, review and ship software with your coding agent.**

Describe the task with `/god` in Claude Code or `$god` in Codex and
[T3 Code](#t3-code). The agent plans, tests and gets independent review.
You decide when to ship.

[Install](#install) · [Workflow](#how-it-works) · [New in 7.6](#whats-new-in-76) · [Commands](#commands)

## Install

Use Node.js 18 or later. Install or update both hosts in your terminal.
Omit either host flag to install for one host.

```sh
npx -y @hxp-tools/godpowers@latest --claude --codex --global
npx -y @hxp-tools/godpowers@latest doctor
```

In Codex, review new hooks under `/hooks`. Run `/god-init` in Claude Code
or `$god-init` in Codex once per repository.

See [installation options](docs/reference.md#installation) for local installs
and other hosts. [Grok Build](docs/reference.md#grok-build) imports Claude
Code hooks for context, commit checks and reminders.

If you configured a [per-edit hook](docs/reference.md#per-edit-feedback-hook)
before 7.4.1, update it to pass the reviewed template with `--expect`.

### T3 Code

On the machine running your T3 agents:

```sh
npx -y @hxp-tools/godpowers@latest --t3 --global
```

T3 uses the terminal skills, agents and hooks. Add `--codex` or `--claude`
to select one host. Skip installation if both are current.

In T3 Code, choose **Restart agent session**. Run `$god-init` once per
project. Use `$god` for tasks and `$god-status` for handoffs.
[Provider setup and limits](docs/reference.md#t3-code).

### OpenCode

Install nine skills and four subagents in OpenCode.

```sh
npx -y @hxp-tools/godpowers@latest --opencode --global
```

Restart OpenCode and ask it to use the `god-init` skill in your project.
[Local installs, updates and checks](docs/reference.md#opencode).

## How it works

Use `$` in place of `/` in Codex and T3 Code.

Start with `/god Add a CSV export for orders.` The agent checks download
permissions because the export touches private data.

![Plan the columns, test and build the exporter, review it, check access and release when asked.](https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/workflow.svg)

Small fixes go straight to code and tests. Releases require current evidence.

The planner, executor, reviewer and security auditor return results to the
lead session. Security fixes go back to the builder for tests, then through
fresh review and audit. In Claude Code plan mode, the planner, reviewer
and auditor have only Read, Grep and Glob. The lead supplies diffs, history
and check results. [Four-role trial](docs/behavior-eval.md#four-role-trial).

Claude Code and Codex share [project files](docs/reference.md#project-files)
in `.godpowers/`. Commit that directory with your code. Public repositories expose the
committed ledger. Keep sensitive details private. Use opaque finding IDs and
publication-safe summaries. Exclude temporary ledger files from commits,
including any left by interrupted writes.

## What's new in 7.6

**Upgrade before your next review.** [Rerun the installer](#install) to update
the CLI and skills together, or update through Claude Code's `/plugin`.
Older `@7` skills omit required arguments.

- Set `--builder` once per builder and `--reviewer` for the reviewer, whose
  provider and model must differ from each builder's. Audit passes also need
  `--reviewer`. Repeat required reviews and audits with the
  [updated commands](docs/reference.md#recording-a-review).
- A failed audit blocks shipping at every risk tier. Fix the findings,
  verify and repeat review and audit. Pass the same `--base` to handoff and ship.

### How Godpowers keeps track of a change

- Reviews and audits apply to the captured tree. In scripts,
  [capture the fingerprint first](docs/reference.md#recording-a-review).
- Handoffs report live evidence, saved notes and one next action.
- Reminders name changes to verification and critical risks.
- Repeated scoped corrections can inform regression tests or decisions.
  [See an example](docs/reference.md#recurring-corrections).

## Try it in a project

Two reports share a CSV exporter and one fails.

| What you want | What to type |
| --- | --- |
| Diagnose the failure without editing files | `/god Why does the customer CSV export fail?` |
| Fix it and check both reports | `/god Fix the customer export. Include SKU and price. Keep the stock export working.` |
| Catch up in a new session | `/god-status What changed in the exporter and what still needs checking?` |

### Catch up after a pause

Ask **“Catch me up”** for a read-only handoff. If the notes await a file
format but the CSV exporter already landed, the agent checks current code
and reports any remaining test gap.

## Commands

| Command | What it does |
| --- | --- |
| `/god` | Answer a question, start a task, or resume work |
| `/god-init` | Set up a project or [migrate from 6.x](docs/migrating-from-6.md) |
| `/god-plan` | Break a goal into steps with acceptance criteria |
| `/god-build` | Write tests and implement the change |
| `/god-review` | Get an independent review in a fresh session |
| `/god-harden` | Check for security risks |
| `/god-ship` | Check release requirements, ship, and verify the result |
| `/god-status` | Summarize progress, changes, and open risks without editing files |

### Optional deeper review

In this checkout, `/god-review --council` and `/god-harden --council`
each request three independent sessions of the existing role. Add `--deep`
for one exchange on disputes. Each stage defaults to one session. Request both to run review first.

Preview affected decisions, tests and requirements with
`node bin/godpowers.js status --handoff --proposed-path lib/status.js`.
[Linked work and Councils](docs/reference.md#linked-work) require matching
skills and CLI.

<details>
<summary>Run checks from the terminal</summary>

Use `npx -y @hxp-tools/godpowers@7` in place of `godpowers` below, or
install the CLI with `npm install -g @hxp-tools/godpowers`.

Review commands and scripts before running them. For a project using
`npm test`:

```sh
godpowers verify "npm test"
godpowers status --handoff
godpowers gate ship
godpowers verdict
```

Pin the reviewed quick-check template with
`godpowers fast --expect 'eslint {files}'`. The [release requirements](docs/reference.md#gates)
use the project's declared verification command.

The [CLI reference](docs/reference.md#cli) covers `godpowers init`,
`godpowers fingerprint`, `godpowers record`, `godpowers lint`,
`godpowers doctor`, `godpowers budget`, `godpowers migrate --dry-run`,
and `godpowers clean --dry-run`.

</details>

## Limits

Godpowers records check results. Reviewer identities and outcomes are
self-reported and unauthenticated. Anyone who rewrites the ledger can
recompute its digests.

The [published comparison](docs/behavior-eval.md#first-isolated-comparison)
covers six small examples on an earlier version, outside production.

[Reference](docs/reference.md) · [Architecture](ARCHITECTURE.md) ·
[Workflow comparison](docs/stack-comparison.md) · [Contributing](CONTRIBUTING.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Inspiration](INSPIRATION.md)
