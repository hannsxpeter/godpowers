![A request moves through planning, coding, review and release.](https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/godpowers.webp)

# Godpowers

[![npm version](https://img.shields.io/npm/v/%40hxp-tools%2Fgodpowers?label=npm&labelColor=101722&color=69edb8)](https://www.npmjs.com/package/@hxp-tools/godpowers)
[![Release 7.6.0](https://img.shields.io/badge/release-v7.6.0-69edb8?labelColor=101722)](https://github.com/hannsxpeter/godpowers/releases/tag/v7.6.0)
[![T3 Code](https://img.shields.io/badge/T3_Code-Claude_%2B_Codex-f2ebdd?labelColor=101722)](#t3-code)
[![CI on main](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-f2ebdd?labelColor=101722)](LICENSE)

**Plan, build, review and ship software with your coding agent.**

Describe the task in plain language. Use `/god` in Claude Code or
`$god` in Codex and [T3 Code](#t3-code). Godpowers helps the agent plan
the work, run your tests and bring in an independent reviewer.
You decide when to ship.

[Install](#install) · [Workflow](#how-it-works) · [New in 7.6](#whats-new-in-76) · [Commands](#commands)

## Install

With Node.js 18 or later, run these commands in your terminal to install or
update Godpowers in both tools. Omit either host flag if you only use one.

```sh
npx -y @hxp-tools/godpowers@latest --claude --codex --global
npx -y @hxp-tools/godpowers@latest doctor
```

In Codex, review new hooks under `/hooks`. In your repository, run
`/god-init` in Claude Code or `$god-init` in Codex once to set up the project.

See [installation options](docs/reference.md#installation) for local installs
and other hosts. [Grok Build](docs/reference.md#grok-build) imports the
Claude Code hooks for session context, commit checks and verification reminders.

If you configured a [per-edit hook](docs/reference.md#per-edit-feedback-hook)
before 7.4.1, update it to pass the reviewed template with `--expect`.

### T3 Code

Run this on the machine that runs your T3 agents.

```sh
npx -y @hxp-tools/godpowers@latest --t3 --global
```

This installs the same Claude Code and Codex skills, agents and hooks used
in the terminal. Add `--codex` or `--claude` to select just one. If both
are already up to date, skip the install.

In T3 Code, run **Restart agent session**. Type `$god-init` once per
project. Use `$god` for a task or `$god-status` for a read-only handoff.
[Provider setup and limits](docs/reference.md#t3-code).

### OpenCode

Install all nine skills and four subagents directly in OpenCode.

```sh
npx -y @hxp-tools/godpowers@latest --opencode --global
```

Restart OpenCode and ask it to use the `god-init` skill in your project.
See [OpenCode setup](docs/reference.md#opencode) for local installs,
upgrades and verification.

## How it works

The examples use Claude Code's slash commands. In Codex and T3 Code,
replace the leading `/` with `$`.

Suppose you want customers to download their orders. Start with
`/god Add a CSV export for orders.` Godpowers chooses the steps the
task needs. In this example, the export touches private data, so the
agent checks who can download it.

![Plan the columns, test and build the exporter, review it, check access and release when asked.](https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/workflow.svg)

For a small fix, the agent can go straight to the change and its tests.
For a release, it checks that the evidence still matches your files.

The lead session sends work to the planner, executor, reviewer and security
auditor through your host. Each returns its result to the lead. A security
fix goes back to the builder for tests, then through a fresh review and audit.
Claude Code gives the planner, reviewer and auditor only Read, Grep and
Glob in plan mode. The lead supplies diffs, relevant history and original
check results for those roles. See the [four-role trial](docs/behavior-eval.md#four-role-trial).

Claude Code and Codex share [project files](docs/reference.md#project-files)
in `.godpowers/`. Commit that directory with your code. In a new session,
ask “Catch me up” to see what landed and what still needs work.

## What's new in 7.6

**Upgrade before your next review.** [Rerun the installer](#install) to
update the CLI and skills together, or update the Claude Code plugin
through `/plugin`. Older skills that call `@7` omit required arguments.

- **Reviews identify everyone who built the change.** Pass `--builder`
  once per distinct builder and `--reviewer` for the independent reviewer.
  The reviewer must use a different provider and model from every builder.
  Audit passes also need `--reviewer` for the auditor. Earlier records stay
  in history. Repeat any required review or audit with the
  [updated commands](docs/reference.md#recording-a-review).
- **Failed security audits block shipping at every risk tier.** Fix the
  findings, verify the change and repeat review and audit. The handoff and
  ship gate can use the same `--base`.

### How Godpowers keeps track of a change

- **Reviews stay with the files that were reviewed.** A delayed pass can no
  longer cover an edit made while the reviewer was working. If you script
  reviews or security checks, [capture the fingerprint first](docs/reference.md#recording-a-review).
- **Handoffs explain why work stopped.** See whether the task is ready,
  blocked, waiting for you, complete or still uncertain, with a reason and
  one next action. The report distinguishes saved notes from live evidence.
- **Reminders name what changed.** A new verification command and an open
  critical risk get different advice. A date-only update stays quiet.
- **Repeated corrections can become tests.** Record a review observation
  and its scope. Look for repeats before adding a regression test or a
  project decision. [See an example](docs/reference.md#recurring-corrections).

## Try it in a project

Suppose two reports share a CSV exporter and only one fails. Your request
determines how far the agent goes.

| What you want | What to type |
| --- | --- |
| Diagnose the failure without editing files | `/god Why does the customer CSV export fail?` |
| Fix it and check both reports | `/god Fix the customer export. Include SKU and price. Keep the stock export working.` |
| Catch up in a new session | `/god-status What changed in the exporter and what still needs checking?` |

### Catch up after a pause

Ask **“Catch me up”** to see why work stopped and whether to continue,
revise the approach or retire the task. Suppose the notes say a report
is waiting for your choice of file format. If you already chose CSV and
another change added the exporter, the agent checks what landed and
points out any remaining test gap. It leaves your files and PRs alone.

## Commands

Start with `/god` to let the agent choose the steps, or ask for one directly.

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

In this checkout, ask for `/god-review --council` or
`/god-harden --council` to get three independent readings from the existing
role. Add `--deep` for one exchange about disputed findings. Each stage
defaults to a single session. Requesting both runs review first.

`/god-status` shows which decisions, tests and requirements a change affects.
Try `node bin/godpowers.js status --handoff --proposed-path lib/status.js`
to preview an edit. See [linked work and Councils](docs/reference.md#linked-work)
for evidence, recovery and limits. These options require matching skills and CLI.

<details>
<summary>Run checks from the terminal</summary>

Use `npx -y @hxp-tools/godpowers@7` in place of `godpowers` below, or
install the CLI with `npm install -g @hxp-tools/godpowers`.

Review each command and the scripts it runs first. In a project that uses
`npm test`, run the check and inspect the release requirements.

```sh
godpowers verify "npm test"
godpowers status --handoff
godpowers gate ship
godpowers verdict
```

For a quick check, pass the exact template you reviewed, for example
`godpowers fast --expect 'eslint {files}'`. Only the project's declared
verification command counts toward the [release requirements](docs/reference.md#gates).

The [CLI reference](docs/reference.md#cli) covers `godpowers init`,
`godpowers fingerprint`, `godpowers record`, `godpowers lint`,
`godpowers doctor`, `godpowers budget`, `godpowers migrate --dry-run`,
and `godpowers clean --dry-run`.

</details>

## Limits

Godpowers records the check it runs. The CLI compares the declared
identities. It cannot authenticate the people or sessions behind them.
Review, security and release outcomes are self-reported. Anyone who can rewrite the full
ledger can also recompute its digests.

The [published comparison](docs/behavior-eval.md#first-isolated-comparison)
covers six small examples on an earlier version. It does not measure
production performance.

[Reference](docs/reference.md) · [Architecture](ARCHITECTURE.md) ·
[Workflow comparison](docs/stack-comparison.md) · [Contributing](CONTRIBUTING.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Inspiration](INSPIRATION.md)
