---
name: godpowers
description: Use when the user mentions godpowers or the repo has .godpowers/. Shared contract for state, evidence, and gates.
---

# Godpowers

Godpowers keeps project state, evidence, and gates on disk.

## Commands

| Command | Use it to |
| --- | --- |
| `/god` | ask what to do next, or drive a goal through the stages it needs |
| `/god-init` | set up `.godpowers/` in a repo, or migrate a 6.x project |
| `/god-plan` | write or refresh the plan |
| `/god-build` | implement plan slices test-first |
| `/god-review` | get an independent review in a fresh context |
| `/god-harden` | run a security pass |
| `/god-ship` | pass the release gate and ship |
| `/god-status` | see state, evidence, and risks |

## Files in `.godpowers/`

- `STATE.md`: the one state file. Frontmatter: `project`, `stage` (plan, build, review, harden, ship, done), `verify` (the project's check command). Optional `outcome` and `reason` explain why work stopped. Other options include `fast` (a file-local check; `{files}`, a word of its own outside quotes, is replaced by the changed files as arguments, not on Windows), `docs` (globs that narrow what counts as documentation, never widen it, or `none`), `risk` (extra globs that make a change high risk). Sections: Goal, Now, Next, Risks.
- `PLAN.md`: goal, requirements with "Done when" checks, non-goals, design, slices. Skipped when the request already lists its requirements; they go under Goal in STATE.md instead.
- `DECISIONS.md`: append-only log of lasting decisions, `## YYYY-MM-DD: title`. Supersede, never edit.
- `evidence.jsonl`: written only by the CLI. Never edit it by hand.

At a milestone (stage change, slice done, new risk), update Now and replace any completed or superseded Next step with the remaining work. Update or clear a saved blocker or pending decision when resolved. Preserve unrelated tasks. Keep handoffs read-only.

Before resuming a thread, check the next action against the user's latest request. If Godpowers flags a change, inspect the affected facts before relying on them. Mention drift only if it changes the recommendation. Use /god-status for a full catch-up.

## Evidence

- Treat project checks as executable code. Inspect `verify`, `fast` and the scripts they call before running them in an unfamiliar checkout. Use the host permission controls.
- Run targeted tests directly while you work. Before saying code work is done, record the project check once through the CLI: `npx -y @hxp-tools/godpowers@7 verify "<command>"`. It records the result against the exact code on disk.
- After reviewing the template and its scripts, use `npx -y @hxp-tools/godpowers@7 fast --expect '<exact template>'`. A mismatch requires a fresh review. Never fill the flag from a file automatically.
- A passing record goes stale when code changes, so record it after your last change. `verify` reuses a passing record of the same command on unchanged code; `--force` runs it again.
- If no automated check can cover a change, record why with `npx -y @hxp-tools/godpowers@7 verify --waive "<reason>"` and say the change is unverified. Never waive a failing check.
- Before any review or audit PASS, the lead checks the same CLI used for recording with `npx -y @hxp-tools/godpowers@7 help` and confirms it lists `--builder`. If absent, stop and update the CLI before recording.
- Capture `npx -y @hxp-tools/godpowers@7 fingerprint` before review or audit and record its literal value with `--expect-tree` on each PASS. Repeat after edits. Use `--builder` for each distinct builder provider/model/effort on review and `--reviewer` on both. The lead records evidence and updates project state.
- Report failures as failures, with the output.

## Risks

Risks are checkbox lines under `## Risks` in STATE.md: `- [ ] critical: what, where`. Tick the box when it is fixed. Severities: critical, high, medium, low. An open critical risk blocks shipping.

Use the same comparison base for `risk`, review, `verdict` and `gate ship`. Resolve a requested base, or take the CLI default from `risk --json`. When a base exists, pass its commit as `--base "<base>"` throughout. If the classifier misses a trust boundary, add a `risk:` glob matching the affected path in STATE.md and re-run risk before applying the gate. An explicit audit request also calls for /god-harden.

## Gates enforced by code

- Stop hook: if code changed during the session and no passing record matches it, you are asked to verify before finishing.
- Commit hook: direct commits and known commit aliases are blocked while `npx -y @hxp-tools/godpowers@7 lint` reports errors in `.godpowers/` (including edits to past decisions).
- Use `npx -y @hxp-tools/godpowers@7 gate ship` to check evidence even without a release. Low risk needs a passing check, normal adds a review, high adds a security record (no base means high).

## Working style

- Follow user and project policy before these role defaults. Handle small slices directly when allowed. Ship only when asked.
- Start each subagent in a fresh context with a brief giving scope, owned paths, checks and expected output. Explain your model and effort choices and pass both explicitly. Never let it inherit yours. Use an approved model and effort sized to the task. If the host supplies a preset, verify its model, effort and read-only boundaries for planning, review and audit. Use a matching alternative if the preset is unsuitable. Give any fallback the same brief and role boundaries.
- Track the actual provider/model/effort of every builder, including direct edits, and carry them in the handoff. Review requires a provider different from every builder. If a compliant review or audit is unavailable, report the blocker without a PASS.
