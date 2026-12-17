<p align="center">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/hero.svg" alt="Godpowers. Eight powers, one boss, no done without evidence." width="100%">
</p>

[![npm](https://img.shields.io/npm/v/@hxp-tools/godpowers)](https://www.npmjs.com/package/@hxp-tools/godpowers)
[![CI](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml/badge.svg)](https://github.com/hannsxpeter/godpowers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Godpowers helps coding agents pick up unfinished work and verify what they
ship. It keeps project notes in Git and records which checks passed on which
files. In Claude Code and Codex, hooks flag changes between turns and ask
for missing checks before the agent stops.

## Install

Use Node.js 18 or later. To install the latest npm release for both hosts,
run these commands in a terminal. Omit either host flag for a single host.

```bash
npm view @hxp-tools/godpowers@latest version
npx -y @hxp-tools/godpowers@latest --claude --codex --global
npx -y @hxp-tools/godpowers@latest doctor
```

**The `--handoff` flag and per-turn notices require 7.4.0 or later.** If npm still
reports an older version, use the [tagged source](docs/reference.md#install-from-a-tag)
for those features. If a different `godpowers` runs in your shell, see the
[upgrade steps](docs/migrating-from-6.md#1-reinstall).

In Codex, open `/hooks` to review and trust the new hooks. In a new project,
run `/god-init` once. In an existing Godpowers project, start with `/god`
to see where you stand.

Use `--local` for a project install or `--all` for every supported host.
Hosts other than Claude Code and Codex get the skills and agents only.
The [installation guide](docs/reference.md#installation) covers upgrades,
the Claude Code plugin and removal.

## Picking up work

The first and last examples run inside your coding agent. For the
terminal example, use the [CLI](#cli-at-a-glance) or the
[installed host copy](docs/reference.md#install-from-a-tag).

| What you want | What to run | What happens |
| --- | --- | --- |
| Check an old thread | `/god-status Catch me up on the CSV fix` | The agent checks recent commits, local edits, evidence and available PR information. It recommends continuing, revising or retiring the task without changing it. |
| Inspect the checkout from a terminal | `godpowers status --handoff` | The CLI shows the saved next step alongside the branch, commit, changed files and checks. Add `--json` for scripts. |
| Resume work | `/god Take over the CSV fix` | The agent reconciles the plan with the checkout before editing. Repairs start with a reproduction. Performance work starts with a baseline. |

For example, a saved note might still say to implement comma escaping.
A catch-up can spot the commit that finished it and point out the next gap.

> Comma escaping already landed. Quote handling is unfinished. The new
> quote test is untracked and the project check skips it. Include it in
> the check before relying on a pass.

On macOS and Linux, Claude Code and Codex [check for changes between
turns](docs/reference.md#changes-between-turns). A branch switch, new commit,
updated local target ref or changed project note prompts a short reminder.
Unchanged turns stay quiet. Ask for a catch-up to check uncommitted source
edits or PR activity.

## The quest map

<p align="center">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/quest-map.svg" alt="Quest map: init, plan, build, review, harden, then the ship gate as the final boss." width="100%">
</p>

`/god` picks the steps the task needs. It can answer a question directly,
verify a small fix or take a feature through an independent review. It adds
a security pass for sensitive changes and ships only when you ask.

## Your powers

| Power | What it does |
| --- | --- |
| `/god` | Front door: the next step, or drive a goal through the stages it needs |
| `/god-init` | Set up `.godpowers/`, detect your check command, or migrate a 6.x project |
| `/god-plan` | Write `PLAN.md`: goal, requirements with "Done when" checks, design, slices |
| `/god-build` | Implement slices test-first and record the checks |
| `/god-review` | Independent review in a fresh context, then fix and record |
| `/god-harden` | OWASP Top 10 pass with dependency and secret checks |
| `/god-ship` | Pass the ship gate, then deploy, verify health, record |
| `/god-status` | Check progress or get a read-only handoff for the next session |

The four optional agents are `god-planner`, `god-executor`, `god-reviewer`
and `god-security-auditor`. The calling agent sets the model and reasoning
effort when delegating. The eight commands and four agents share about
6,800 tokens of instructions. About 600 tokens load per session.

## Achievements

An achievement is a record in `.godpowers/evidence.jsonl`, and it is earned
only with real evidence. Each record is tied to a fingerprint of the tracked
and untracked files (not ignored files, and not `.godpowers/`). When that
fingerprint differs, the record is stale until you earn it again, and it counts
again if the code returns to the fingerprint it was recorded on.

<p align="center">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/badge-verified.svg" alt="Achievement: Verified. The declared check passed on this exact code." width="240">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/badge-reviewed.svg" alt="Achievement: Reviewed. A fresh-context review passed on this exact code." width="240">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/badge-hardened.svg" alt="Achievement: Hardened. A security pass passed on this exact code." width="240">
  <img src="https://raw.githubusercontent.com/hannsxpeter/godpowers/main/docs/assets/badge-shipped.svg" alt="Achievement: Shipped. The ship gate passed and the release was recorded." width="240">
</p>

| Achievement | Earned by |
| --- | --- |
| Verified | `godpowers verify` runs the check declared in `STATE.md` and it passes |
| Reviewed | `/god-review` records a passing review from a fresh context |
| Hardened | `/god-harden` records a passing security pass |
| Shipped | `/god-ship` passes the ship gate and records the release |

## The ship gate

`godpowers gate ship` checks the evidence required by the risk of the
change since the [base release](docs/reference.md#gates).

| Risk tier | Covers | To pass the gate |
| --- | --- | --- |
| Low | Only documentation and test files changed | A passing check |
| Normal | Everything else | A passing check and a passing review |
| High | Sign-in and authorization, sessions, crypto, secrets, migrations, payments, CI, Docker, Terraform, Kubernetes, deploy folders, or a path matching your `risk:` globs | A passing check, a review, and a security record |

An open critical risk always blocks. Without a tag or an explicit `--base`,
the tier is high. Two hooks also run during development.

- **Stop hook.** If a session ends a turn after changing code and there is
  neither a passing run of your declared check nor a recorded waiver for the
  current code (a waiver is not a check run), the agent is asked to run
  `godpowers verify` first. The latest record for the current code decides, so a
  later failed check overrides an earlier waiver. Documentation-only changes pass.
- **Commit hook.** `git commit` is blocked while `godpowers lint` finds errors
  in `.godpowers/`, such as a malformed risk line or an edited past decision.

Other hosts rely on the agent to run the gates. A waiver
(`godpowers verify --waive "<reason>"`) records that no
automated check covers the code; with `verify: none` in `STATE.md`, a waived
check does not block the ship gate and shows as a warning. The full rules, including how records match code, are in the
[reference](docs/reference.md#gates).

## Your save file

Everything lives in `.godpowers/`, which you commit with your code:

- `STATE.md`: the one state file. Frontmatter holds `project`, `stage`, and
  `verify` (your check command); the body holds Goal, Now, Next, and Risks.
- `PLAN.md`: goal, requirements with "Done when" checks, non-goals, design,
  and slices. Skipped when the request already lists its requirements.
- `DECISIONS.md`: an append-only decision log.
- `evidence.jsonl`: written only by the CLI, chained by digest.

## CLI at a glance

The powers call the CLI for you. You can run it directly too. The quick-start
install does not put `godpowers` on your PATH, so run these as
`npx -y @hxp-tools/godpowers@7 <cmd>`, or install the binary with
`npm install -g @hxp-tools/godpowers`.

```text
godpowers init [--verify "<cmd>"]       set up .godpowers/
godpowers status [--json]               stage, evidence freshness, risks, saved next step
godpowers status --handoff [--json]     saved context, branch, local changes and current evidence
godpowers verify "<cmd>"                run a check and record it
godpowers record review|harden|ship --pass|--fail --summary "<text>"
godpowers gate ship [--base <ref>]      the release gate, by risk tier
godpowers risk [--base <ref>]           low, normal, or high since the base
godpowers verdict [--base <ref>]        evidence summary to paste into a PR
godpowers lint                          validate .godpowers/ files
godpowers doctor                        installed hosts, hooks, 6.x leftovers
godpowers budget                        prompt size of the shipped skills
godpowers migrate [--dry-run]           6.x layout to 7.x; archives, backs up instruction files
godpowers clean [--dry-run]             remove 6.x blocks from instruction files
```

Every command and option, including `reviews`, `stats`, `tests`, `fast`, and
the per-edit hook, is in the [reference](docs/reference.md#cli).

## Small on purpose

Godpowers 6 had 124 commands, 41 agents, and 1.35 MB of prompt files. Frontier
models now plan and review well without that scaffolding, so Godpowers 7 keeps
only what a model cannot do alone: state files and enforcement, which now live
in code.

| | 6.4 | 7.x |
| --- | --- | --- |
| Commands | 124 | 8 |
| Agents | 41 | 4 |
| Prompt text shipped | about 1.35 MB | about 27 KB |
| Gates | written instructions | Stop and commit hooks, plus `gate ship` |

## Compare versions

Run `npm run eval:behavior` in the repository to preview six paired cases
without calling a model. The [behavioral suite](docs/behavior-eval.md)
compares 7.3.0 with a candidate on handoffs, debugging, performance and
autonomous work. For a comparison with and without Godpowers on your own
backlog, use the [A/B harness](docs/ab-eval.md).

## Limits

- Review, security, and ship records are attestations: the CLI records that the
  agent says a review passed, bound to the code it reviewed. Only `verify`
  records are backed by an executed command.
- The evidence chain detects hand edits. It cannot stop someone who rewrites
  the whole file and recomputes every digest.
- **Godpowers has no recorded production users.** This disclosure stays
  until that changes.
- The [published comparison](docs/behavior-eval.md#first-isolated-comparison)
  covers six small cases on an earlier candidate. It does not establish
  production performance or measure the prompt hook.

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
