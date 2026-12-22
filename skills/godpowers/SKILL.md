---
name: godpowers
description: Use when the user mentions godpowers or the repo has .godpowers/. Shared contract for state, evidence, and gates.
---

# Godpowers

## Commands

| Command | Use it to |
| --- | --- |
| `/god` | find the next step or drive a goal |
| `/god-init` | set up `.godpowers/` or migrate from 6.x |
| `/god-plan` | write or refresh the plan |
| `/god-build` | implement plan slices test-first |
| `/god-review` | get fresh independent review |
| `/god-harden` | run a security pass |
| `/god-ship` | pass the release gate and ship |
| `/god-status` | see state, evidence, and risks |

## Files in `.godpowers/`

- `STATE.md`: `project`, `stage` (plan, build, review, harden, ship, done), and `verify` (project check). Optional `outcome` and `reason` explain stops. Optional `fast` runs a file-local check. Outside Windows, an unquoted standalone `{files}` expands to changed file arguments. `docs` globs only narrow documentation scope (`none` excludes all). `risk` globs add high-risk paths. Sections are Goal, Now, Next, Risks.
- `PLAN.md`: goal, requirements with "Done when" checks, non-goals, design, slices. If the request lists requirements, put them under Goal in STATE.md instead.
- `DECISIONS.md`: append-only log of lasting decisions, `## YYYY-MM-DD: title`. Supersede, never edit.
- `evidence.jsonl`: only the CLI writes this.

Update Now and replace stale Next steps at stage changes, completed slices and new risks. Update or clear resolved blockers and decisions. Preserve unrelated tasks. Keep handoffs read-only.

Before resuming, check Next against the latest request and verify any flagged changes. Mention drift only if it changes the recommendation. Use /god-status for a full catch-up.

## Evidence

- Inspect `verify`, `fast` and their scripts before running checks in an unfamiliar checkout. Use host permission controls.
- Run targeted tests directly. Before calling code done, record the project check once against the exact tree with `npx -y @hxp-tools/godpowers@7 verify "<command>"`.
- After reviewing the template and its scripts, use `npx -y @hxp-tools/godpowers@7 fast --expect '<exact template>'`. A mismatch requires a fresh review. Never fill the flag from a file automatically.
- Record after the last edit. `verify` reuses a pass for the same command on unchanged code. `--force` reruns it.
- When no automated check can cover the change, use `npx -y @hxp-tools/godpowers@7 verify --waive "<reason>"` and say the change is unverified. Never waive a failing check.
- Before any review or audit PASS, the lead checks the same CLI used for recording with `npx -y @hxp-tools/godpowers@7 help` and confirms it lists `--builder`. If absent, stop and update the CLI before recording.
- Capture `npx -y @hxp-tools/godpowers@7 fingerprint` before review or audit and record its literal value with `--expect-tree` on each PASS. Repeat after edits. Use `--builder` for each distinct builder provider/model/effort on review and `--reviewer` on both. The lead records evidence and updates project state.
- Report failures as failures, with the output.

## Risks

Risks are checkbox lines under `## Risks` in STATE.md: `- [ ] critical: what, where`. Tick the box when it is fixed. Severities: critical, high, medium, low. An open critical risk blocks shipping.

Use the same base for `risk`, review, `verdict` and `gate ship`. Resolve the requested base or use the default from `risk --json`. Pass the commit as `--base "<base>"` throughout when available. If risk misses a trust boundary, add a `risk:` glob matching the path in STATE.md and rerun risk before gating. Explicit audit requests also call for /god-harden.

## Gates enforced by code

- The Stop hook requests verification before finishing when session edits lack a matching pass.
- The commit hook blocks commits and known aliases while `npx -y @hxp-tools/godpowers@7 lint` reports errors in `.godpowers/` (including edits to past decisions).
- Run `npx -y @hxp-tools/godpowers@7 gate ship` to check evidence even without releasing. Low risk needs a check pass, normal adds review, and high adds security (no base means high). A current failed security audit blocks shipping at every tier.

## Resuming work

The lead alone updates state, dispatches workers and records evidence. For linked work, recovery or an explicit Council, load `npx -y @hxp-tools/godpowers@7 help --workflow` on demand. Use the same CLI throughout. A missing protocol blocks tracked work. Never downgrade an explicit mode.

## Working style

- Follow user and project policy before these role defaults. Handle small slices directly when allowed. Ship only when asked.
- Brief each fresh subagent with scope, owned paths, checks and output. Choose an approved model and effort sized to the task, explain both and pass both explicitly. Never let it inherit yours. Verify the preset model, effort and read-only boundaries for planning, review and audit. Use a compliant fallback with the same brief and boundaries. Claude Code read-only presets allow only Read, Grep and Glob. The lead supplies shell evidence when needed.
- Include each builder's actual provider/model/effort in the handoff, including direct edits. Review requires a fresh session separate from every builder, on any provider that policy allows. Report a blocker without a PASS if compliant review or audit is unavailable.
