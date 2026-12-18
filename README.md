# Godpowers

[![npm version](https://img.shields.io/npm/v/%40hxp-tools%2Fgodpowers?label=npm&color=cb3837)](https://www.npmjs.com/package/@hxp-tools/godpowers)
[![Release 7.5.0](https://img.shields.io/badge/release-v7.5.0-2563eb)](https://github.com/hannsxpeter/godpowers/releases/tag/v7.5.0)
[![T3 Code](https://img.shields.io/badge/T3_Code-Claude_%2B_Codex-7c3aed)](#t3-code)
[![CI on main](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Godpowers** is an open-source toolkit for planning, building, reviewing,
and shipping software with Claude Code and Codex, including in [T3 Code](#t3-code).

It combines reusable skills, specialized agents, automated checks, and
persistent project memory into a shared development workflow.

Give `/god` a task in plain language. For a bug, it guides the agent through
reproducing the failure and checking the fix. For a larger feature, it can
break the work into steps and bring in a second agent to review the changes.
You decide when to ship.

## What's new in 7.5

**Upgrading from 7.4?** [Rerun the installer](#install) before your next
review. If you use the Claude Code plugin, update Godpowers through
`/plugin` instead. Older skills that call `@7` omit the new required
`--expect-tree` argument. Existing review records still work.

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

## How it works

Skills guide the work. Specialized agents can take on tasks such as code
review. Hooks remind the agent to run your project's checks before it
finishes. The command-line tool records which version of the code passed
so you can tell when a later edit makes a result out of date.

Claude Code and Codex read the same [project files](docs/reference.md#project-files)
in `.godpowers/`. Commit that directory with your code so you can start a
feature in one tool and pick it up in the other with the plan, decisions,
and test results intact.

## Install

With Node.js 18 or later, run these commands in your terminal to install or
update Godpowers in both tools. Omit either host flag if you only use one.

```sh
npx -y @hxp-tools/godpowers@latest --claude --codex --global
npx -y @hxp-tools/godpowers@latest doctor
```

In Codex, review new hooks under `/hooks`. Open your repository in Claude
Code or Codex and run `/god-init` once to set up the project.

See [installation options](docs/reference.md#installation) for local installs
and other hosts. The guide covers Grok Build rules, agents and the Git
commit check through Claude Code hooks.
If you configured a [per-edit hook](docs/reference.md#per-edit-feedback-hook)
before 7.4.1, update it to pass the reviewed template with `--expect`.

### T3 Code

Run this on the machine that runs your T3 agents.

```sh
npx -y @hxp-tools/godpowers@latest --t3 --global
```

This installs the same Claude Code and Codex skills, agents and hooks used
in the terminal. Add `--codex` or `--claude` to select just one. If both
are already up to date, skip the install. In T3 Code, run **Restart agent
session** and type `$god-init` once per project. Use `$god` for a task or
`$god-status` for a read-only handoff. [Provider setup and limits](docs/reference.md#t3-code).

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

Godpowers records the check it runs. Reviewers and agents report review,
security, and release outcomes themselves. Anyone who can rewrite the full
ledger can also recompute its digests.

The [published comparison](docs/behavior-eval.md#first-isolated-comparison)
covers six small examples on an earlier version. It does not measure
production performance.

[Reference](docs/reference.md) · [Architecture](ARCHITECTURE.md) ·
[Workflow comparison](docs/stack-comparison.md) · [Contributing](CONTRIBUTING.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Inspiration](INSPIRATION.md)
