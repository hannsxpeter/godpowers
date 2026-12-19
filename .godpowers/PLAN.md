# Godpowers implementation plan

**Delivered in PR #120 and released in 7.7.0.** Baseline 7668216 includes the 7.6.0 handoffs, low-risk failed audit protection and the CSV handoff timing fix. See the [previous plan](archive/v7.6.0/PLAN.md) and the [live 7.7.0 trial](../docs/behavior-eval.md#live-godpowers-770-trial-in-codex-and-claude-code).

## Goal

A returning developer can see why a choice was made, what a proposed edit could affect, which requirements have evidence and what to do next. A maintainer can verify that packaging the same checkout twice produces identical archives.

Keep the eight commands and four agents. A developer can request three independent perspectives for code review, security audit or both. Share the Council workflow across the two stages and load its instructions only on request.

Start with packaging, which can land independently. Then deliver better handoffs, coverage, memory and impact analysis. Use those capabilities to give each Council the relevant context and to compare findings across revisions.

[Agent map](#how-the-agents-work-together) | [Routing and recovery](#routing-and-recovery) | [Council](#one-council-workflow-for-two-stages) | [Connection checks](#connection-checks) | [Build order](#slices)

## Requirements

- R1: Remember decisions and review findings within one project. Done when: Two related findings with different wording can lead to one confirmed lesson. Accept, reject, defer, reopen and supersede retain their sources and reasons. An unrelated edit leaves a decision intact. A changed source prompts reconsideration.
- R2: Preview impact before editing and reconcile it with the actual change. Done when: A proposed path identifies linked requirements, decisions, tests and documentation. An additional changed path updates the report. Missing links and ambiguous moves remain visible.
- R3: Explain the next step on a fresh, dirty or stale checkout. Done when: The same report distinguishes absent, outdated, ineligible, failed and unreadable evidence, gives one justified action and preserves existing gate results. Reading it changes no files or Git state.
- R4: Show progress by requirement. Done when: Each requirement shows implementation, exercise, verification and independent review separately. A passing suite alone cannot fill a row. Changing acceptance criteria or code invalidates the affected evidence links.
- R5: Check package reproducibility in the release pipeline. Done when: Two local packs match by filename, manifest and SHA-256. A mismatch, timeout or failed pack stops the release check and leaves no archives in the checkout.
- R6: Connect the existing eight commands and four agents. Done when: Every delegated task returns to the lead with an owner and a next action. A new session can route an audit fix to its builder and recover the requested review and audit modes. Tests assert the exact command and agent names. Old projects work without migration, budgets pass and production dependencies remain zero.
- R7: Offer Council for code review through `/god-review`. Done when: Three isolated `god-reviewer` sessions assess the same change. The report links findings to code, requirements and tests, preserves dissent and records one eligible review outcome for the round.
- R8: Offer Council for audits through `/god-harden`. Done when: Three isolated `god-security-auditor` sessions assess the same revision. A critical or high finding from any one session blocks a pass until resolved. A fix requires verification, fresh independent review and another audit.

## Links

```json
{
  "R1": {"slices": [6], "files": ["lib/project-memory.js", "lib/reviews.js"], "tests": ["test/project-memory.test.js", "test/corrections.test.js"], "docs": ["docs/reference.md"], "decisions": ["linked-evidence"]},
  "R2": {"slices": [7], "files": ["lib/impact.js", "lib/risk.js"], "tests": ["test/impact.test.js", "test/inspection.test.js"], "docs": ["docs/reference.md"], "decisions": ["linked-evidence"]},
  "R3": {"slices": [2, 3, 8], "files": ["lib/status.js", "lib/verdict.js", "lib/inspection.js", "lib/gate.js", "skills/god-status/SKILL.md"], "tests": ["test/inspection.test.js", "test/handoff.test.js", "test/verdict.test.js"], "docs": ["docs/reference.md"], "decisions": ["linked-evidence"]},
  "R4": {"slices": [4, 5], "files": ["lib/coverage-links.js", "lib/cli.js", "lib/evidence.js", "lib/templates.js", "lib/lint.js", "lib/json-keys.js"], "tests": ["test/coverage-links.test.js", "test/inspection.test.js"], "docs": ["docs/reference.md"], "decisions": ["linked-evidence"]},
  "R5": {"slices": [1], "files": ["package.json", "scripts/check-pack.js", "scripts/check-pack-reproducibility.js"], "tests": ["test/pack-reproducibility.test.js"], "docs": ["CONTRIBUTING.md"], "decisions": []},
  "R6": {"slices": [2, 3, 4, 5, 8, 11], "files": ["lib/state.js", "lib/handoff.js", "lib/workflow.md", "skills/god/SKILL.md", "skills/godpowers/SKILL.md", "skills/god-init/SKILL.md", "skills/god-plan/SKILL.md", "skills/god-build/SKILL.md", "skills/god-ship/SKILL.md", "agents/god-planner.md", "agents/god-executor.md", "scripts/behavior/cases.js"], "tests": ["test/behavior-agents.test.js", "test/behavior-cases.test.js", "test/behavior-council.test.js", "test/package.test.js"], "docs": ["README.md", "ARCHITECTURE.md", "docs/behavior-eval.md"], "decisions": ["linked-evidence"]},
  "R7": {"slices": [8, 9, 11], "files": ["lib/council.js", "skills/god-review/SKILL.md", "agents/god-reviewer.md"], "tests": ["test/council.test.js", "test/behavior-council.test.js"], "docs": ["docs/reference.md", "docs/behavior-eval.md"], "decisions": ["optional-council"]},
  "R8": {"slices": [8, 10, 11], "files": ["lib/council.js", "skills/god-harden/SKILL.md", "agents/god-security-auditor.md"], "tests": ["test/council.test.js", "test/behavior-council.test.js", "test/gate.test.js"], "docs": ["docs/reference.md", "docs/behavior-eval.md"], "decisions": ["optional-council"]}
}
```

## Non-goals

No new slash commands, CLI subcommands, installed agents, background jobs, database or remote service. No automatic Council dispatch, policy changes, edits, retries or releases from recommendations. No language-specific dependency index. Keep exact-tree checks, independent review and security requirements intact.

## Design

### Where each capability lives

| Existing command | Responsibility |
| --- | --- |
| `/god` | Select the smallest authorized next step. Keep questions and catch-ups read-only. |
| `/god-init` | Keep the four project files. New plan examples show optional links. |
| `/god-plan` | Give requirements stable IDs, link slices and preview likely impact. |
| `/god-build` | Check actual impact, mark implemented slices and attach exercise and verification evidence. |
| `/god-review` | Review the change and its tests. Offer an optional code review Council. |
| `/god-harden` | Audit affected trust boundaries and failure paths. Offer an optional audit Council. |
| `/god-status` | Explain one next action, coverage gaps, pending Council work and relevant past decisions. |
| `/god-ship` | Show remaining gaps alongside the existing ship gate. Release checks include reproducibility. |

### How the agents work together

The lead is the user's current session. It calls the four installed roles through the skills below, checks their returns and decides which step follows. Only the lead edits `.godpowers/`, records evidence or handles delivery. The shared `godpowers` skill supplies guidance on demand. The arrows show who receives each result. The routing table gives the order and stop conditions.

```mermaid
flowchart TB
    Start["/god"]
    Init["/god-init"]
    Status["/god-status"]
    Lead["Lead session"]
    Plan["/god-plan"]
    Build["/god-build"]
    Review["/god-review"]
    Audit["/god-harden"]
    Ship["/god-ship"]
    Planner["god-planner"]
    Executor["god-executor"]
    Reviewer["god-reviewer"]
    Auditor["god-security-auditor"]
    Start -->|Setup if requested| Init
    Init -->|Setup result| Lead
    Start -->|Catch up| Status
    Status -->|Read-only recommendation| Lead
    Start -->|Authorized goal| Lead
    Lead -->|Goal and decisions| Plan
    Plan -->|Draft the slices| Planner
    Planner -->|Plan and assumptions| Lead
    Lead -->|Slice or correction| Build
    Build -->|Owned paths and checks| Executor
    Executor -->|Changes and original results| Lead
    Lead -->|Verified change| Review
    Review -->|One or three sessions| Reviewer
    Reviewer -->|Findings and verdict| Lead
    Lead -->|Audit prerequisites met| Audit
    Audit -->|One or three sessions| Auditor
    Auditor -->|Findings and verdict| Lead
    Lead -->|Authorized delivery| Ship
    Ship -->|Blocker or health result| Lead
```

| Role | What the lead sends | What returns and who uses it |
| --- | --- | --- |
| `god-planner` | Latest goal, constraints, decisions, proposed paths and known impact | Draft requirements, acceptance checks, linked slices, assumptions and open decisions. The lead resolves scope, saves the plan and briefs the executor. |
| `god-executor` | One slice, requirement IDs, owned paths, reproduction steps and exact checks | Changed paths, failing and passing runs, exercised behavior, gaps and actual builder identity. The lead compares planned and actual impact, integrates changes and verifies the combined tree before review. |
| `god-reviewer` | Diff and base, fingerprint, requirement tokens, relevant decisions, test guard findings and original results | Covered IDs, gaps, cited findings, verdict and identity. The lead records the round and routes each fix to its owner. An eligible pass supplies the review reference for an audit. |
| `god-security-auditor` | Same candidate and base, applicable review reference, entry points, trust boundaries and original results | Security coverage, omitted checks, findings, verdict and identity. The lead reopens affected requirements, assigns fixes or checks readiness for delivery. |

The planner, reviewers and auditors work read-only. Workers never dispatch each other. Give every worker explicit scope, permissions, model and effort. Confirm the actual identity on return. When a check is blocked, the lead supplies the original output for the same tree or reports the gap. Never pass a builder's conclusions to an independent reviewer as evidence.

### Routing and recovery

| Entry or event | Lead's next step | When to stop |
| --- | --- | --- |
| Question or catch-up | `/god` uses `/god-status` to compare the latest request with saved work and live evidence. | Return the answer or one recommendation. No dispatch or writes. |
| New project or resumed work | For missing or legacy state, direct the user to `/god-init`. On authorized resume, reconcile the branch, outstanding assignments and evidence first. | Setup ends after verification and installation diagnostics. Superseded work ends with an explanation. |
| New build | Use `/god-plan` for unclear work. Clear requirements can go straight to `/god-build`. The lead may plan or build small changes directly and counts as a builder for any code it writes. | Send an unresolved scope decision back to the user. A plan-only request ends with the plan. |
| Check fails or scope expands | Give the original builder the failed check and affected paths. Return changed acceptance criteria to planning before implementation. Re-evaluate risk and coverage after integration. | Hold on missing ownership, unresolved scope or retry limits. |
| Verification passes | Low risk can finish. Normal adds `/god-review`. High adds `/god-harden` after review. Explicit requests add the named stage at any tier. Use one resolved base throughout. | Never substitute a Council from the other stage. No base keeps the high tier. |
| Review or audit finds a defect | The lead validates the finding. For an authorized fix, send its ID, location, expected behavior and regression test to the original builder. Verify the fix and repeat review. A pending audit follows that review, even after a low-risk audit fix. | A review-only or audit-only request ends with findings. Unknown independence or an unresolved blocker prevents a pass. |
| Delivery requested | `/god-ship` checks outstanding work, the gate, target drift and release checks. Route missing evidence to its owning step. Recheck changes before delivery. | Without delivery authorization, report readiness. After authorized delivery, record the observed health result. Failed health checks leave recovery open. |

**Recover after a restart.** For work spanning sessions, the lead saves one bounded JSON object under an optional `## Handoff` heading in `STATE.md`. Keep the work ID, resolved base, slice and path owners, actual builder identities, open finding IDs and separate review and audit requests. Save both requested modes before the first dispatch. Before each round add its ID, fingerprint, prerequisite record IDs and pending status. Update the entry only during authorized work. Keep raw logs and private session details out of the file.

On resume, `lib/state.js` and `lib/status.js` reconcile this context with the latest instruction and the ledger. Saved state cannot authorize dispatch or prove success. Keep requests and their completed rounds through delivery. If interrupted after recording, recover the matching record once. After delivery, retire the entire Handoff. If an assessment is missing, restart the incomplete round in fresh contexts on authorized resume. Never mix assessments across rounds. Preserve the original owner across fixes. If unavailable, record an explicit reassignment under host policy and retain all prior builders for independence checks.

**Example.** A review Council passes revision A. An audit Council flags a disclosure. The lead sends the finding to the executor. A new session resumes after the fix on revision B. It sees both requested modes, verifies B, obtains a new review on B, then supplies that review ID to a new audit on B. Neither the pass from A nor an audit that preceded B's review can finish the requested sequence.

### One Council workflow for two stages

| Mode | Code review | Audit |
| --- | --- | --- |
| Standard, unchanged | `/god-review` | `/god-harden` |
| Three independent assessments and a consolidated report | `/god-review --council` | `/god-harden --council` |
| Also examine disputed findings in one follow-up exchange | `/god-review --council --deep` | `/god-harden --council --deep` |

These options belong to the existing skills. Preserve the review base argument. Explain that `--deep` requires `--council` if supplied alone. Risk can prompt a recommendation. Only an explicit request starts a Council. Selecting it for one stage leaves the other stage at its usual setting. An explicit request for both runs review first, then audit once prerequisites pass.

| Perspective | Code review with `god-reviewer` | Audit with `god-security-auditor` |
| --- | --- | --- |
| 1 | Correctness, edge cases and failure paths in the diff | Access control, privacy, untrusted input and trust boundaries |
| 2 | Simplicity, maintainability and compatibility | Reliability, concurrency, data integrity and recovery |
| 3 | Acceptance criteria, regression risks and tests the runner misses | Architecture, dependencies and failures that cross components |

**Run a round**

1. The lead captures the fingerprint before dispatch and freezes the base, scope, requirements, relevant decisions, impact report and original check results. Designate one eligible participant to own the full standard review or audit. Its perspective adds focus while retaining every standard check.
2. The host starts three fresh read-only sessions of the existing role, concurrently or sequentially. Each sees the same evidence and its own focus. Withhold the other assessments until all three are submitted. Apply the host's model, effort, spending and builder independence rules to every participant. Support multiple eligible providers without hardcoding them.
3. Each participant returns its identity, scope inspected, gaps, verdict and findings with severity, location, evidence and consequence. The lead merges duplicates, retains disagreements and verifies findings. In deep mode, share the disputed evidence for one response from each participant. Preserve first assessments separately from changed conclusions.
4. The designated reviewer or auditor considers the consolidated findings and returns a final verdict. No vote or average score can dismiss a blocker. Cite evidence for each resolution. Send accepted fixes to the original builder. Append confirmed decisions to project memory and compare new, recurring, resolved and unverified findings with the prior round. A finding omitted in a later report stays unverified until checked.
5. After a fix, rerun the project check and repeat the required stages with a fresh fingerprint, retaining the requested mode for each. An audit fix returns to independent review before another audit. Respect existing review limits and any stricter host rules.

**Evidence and recovery**

Use one shared validator and report formatter for both skills. The lead writes one `review` or `harden` record per completed round. A proposed `--round-stdin` option on those existing recording paths accepts bounded, versioned JSON. Check recording CLI support before dispatch. Preserve `--expect-tree` for passes, the designated participant's identity and all required builder declarations. Match the work ID, stage, mode, round ID, base, fingerprint and prerequisite IDs against the brief. Include the three perspectives, participant identities, verdicts, coverage gaps and concise finding dispositions for a Council. Reject conflicting declarations and replayed round IDs. Redact sensitive details and omit private working notes.

For a requested Council or an audit correction, the lead ties the round to the current check. When review is required, the audit brief must include the ID of the eligible review already recorded for this tree and base. Validate that reference at dispatch, on recording and when reading. Existing `--fail` calls cannot take `--expect-tree`. Validate a Council failure against its captured input fingerprint before appending. Reject a late result if the tree changed, leaving the task pending.

Use one shared completion check in `lib/status.js`, `lib/verdict.js` and `lib/gate.js`. Apply the existing risk rules first. An active request can add obligations, never remove them. A plain pass, an earlier round or a saved done stage cannot satisfy a pending Council. Block completion on contradictory active records. Preserve existing behavior for projects without this metadata.

If isolation or identity cannot be established, a participant is missing, or the fingerprint changes, report the gap and withhold the Council pass. Show pending work in the handoff. Never silently downgrade to a standard run. Reject mixed revisions, duplicate perspectives and malformed Council records. A review cannot satisfy an audit or vice versa. Three assessments count as one round and one observation per distinct finding for memory.

When activating this plan, append a decision narrowing the November 9, 2026 Council exclusion to allow these explicit modes. Retain the low-cost default. Compare standard and Council runs on identical fixtures for additional verified findings, false positives, time and usage. Report simulated and live results separately.

### Handoffs

Use one snapshot, comparison base and validated ledger per report. Reuse `lib/evidence.js`, `lib/risk.js` and the eligibility rules used by `lib/gate.js`. Keep existing JSON fields and distinguish a passing record from an outstanding workflow obligation. Add bounded reason codes and supporting record IDs to `lib/status.js` and `lib/verdict.js`. Redact text before display.

Keep the saved task outcome separate from facts about the current code. A dirty tree can leave the outcome unknown while the report still identifies missing review. Show the first applicable action. Address damaged evidence, critical risks and failed checks first. Respect unresolved user decisions and review limits. Reconcile stale notes or unexpected edits before proceeding. Then show the first missing required check, review or audit. Only suggest delivery when explicitly requested.

**Regression case.** On Scriveno commit `9f23edb`, Godpowers 7.5.4 counted a review that the agent handoff branch correctly excluded because builder identities were absent. Recreate the case with synthetic records. Show the missing identities and the stale notes warning. Once the notes are reconciled, recommend a fresh independent review. Keep the gate blocked until valid evidence arrives. Never restore an older pass.

### Requirement coverage

Read the existing requirements and numbered slice checkboxes in `PLAN.md`. Accept both `R1:` and `R1.` styles. Add an optional `## Links` section with one fenced JSON object keyed by requirement ID. For example, a CSV exporter could link its first requirement to two slices and one decision.

```json
{
  "R1": {
    "slices": [1, 2],
    "files": ["lib/export.js"],
    "tests": ["test/export.test.js"],
    "docs": ["docs/export.md"],
    "decisions": ["csv-escaping"]
  }
}
```

Parse and validate once for lint, handoff and impact. Unlinked requirements stay visible. With no plan, report that coverage is unavailable and preserve the short workflow. Duplicate IDs, invalid paths and broken references produce scoped diagnostics. Treat metadata as data, never as instructions or executable commands.

| Column | Minimum evidence |
| --- | --- |
| Implemented | All linked slices checked. Label this as reported progress. |
| Exercised | A linked behavior check with an explicit claim describing the observed behavior. Label manual observations separately. |
| Verified | A successful linked check with matching command identity, tree and requirement content. Show the declared project check separately. |
| Reviewed | A current eligible independent pass explicitly covering the requirement. Display exemptions as optional. |

Have `status --handoff --json` supply a token per requirement, derived from its ID, text, acceptance check and normalized links. The lead captures tokens before work and passes repeatable `--covers R1@<digest>` to existing `verify` and `record review` calls. Place coverage options before the verification command so project arguments retain their meaning. Use the existing `--claim` for an exercise. A single run can cover several requirements.

Store only optional references on ordinary ledger records. Never retrofit a claim onto a reused result. Explain when a fresh run is needed. Check tokens before a run and again when recording. If the plan changed, withhold the affected links and preserve valid project-level evidence. A changed requirement invalidates its links even though `.godpowers/` is outside the code fingerprint. A code change still invalidates all prior tree-bound passes. Coverage stays advisory.

**Acceptance example.** A test for commas passes while the new quote test sits outside the declared command. The report can show the project check passing, comma handling verified and quote handling unverified. Changing only the quote requirement leaves the comma evidence current. Editing the exporter makes both rows stale.

### Project memory and impact

Use `reviews --corrections` and `lib/reviews.js` to surface candidates from distinct review records. Keep exact repeats and allow an explicit topic within the existing correction scope, such as `hooks/cleanup`. Show the original observations, contrary examples and source IDs. Shared scope alone cannot establish a lesson.

The lead appends confirmed choices to dated `DECISIONS.md` entries. Use optional structured fields for a stable key, scope, disposition, reason, source IDs, relevant paths and their content fingerprints, a revisit condition and the prior decision superseded. Preserve prose-only entries. A rejected suggestion stays quiet while its evidence matches. Changed or unavailable sources, conflicting successors and expired deferrals return for inspection. No disposition can suppress a required check or review.

Add repeatable `--proposed-path` to `status --handoff` for planned edits. For actual edits use the same base as risk classification and the path set from `lib/git.js`. Report explicit links as direct and indirect links through shared decisions as possible. Show the path and reason for each match. Keep proposed and actual changes separate. Surface unlinked paths, deletions and uncertain renames. A missing base or partial read cannot establish that nothing is affected.

Bound file sizes, entries and output. Accept literal project-relative paths only. Reject traversal, control characters and links outside the project. Reuse snapshot hashes where reliable. Never run project scripts, read arbitrary referenced files, fetch, start workers or write caches during inspection.

### Reproducible packages

Adapt [Scriveno's tested script](https://github.com/hannsxpeter/scriveno/blob/8e51418ba471df029e748dba9db9433b2dc53f31/scripts/check-pack-reproducibility.js) under `scripts/`. Preserve attribution for reused code. Run `npm pack --ignore-scripts --json --pack-destination <dir>` offline twice in separate temporary directories under the same Node, npm, OS and file modes. Compare names, sorted paths, sizes, modes and archive digests. Report the first difference and clean up on success or failure.

Keep the file and size checks in `scripts/check-pack.js`. Extend `npm run pack:check` so `npm run release:check` covers both checks in CI and tag verification. Keep scripts outside the shipped package and the publishing runner isolated. This establishes repeatability on one machine. Comparing the public package with the release remains a separate check.

## Connection checks

The baseline is `45e6799`. These tests specify the proposed behavior. Existing tests cover only part of each route.

| Handoff to verify | Gap in the baseline or earlier plan | Required proof | Slices |
| --- | --- | --- | --- |
| Ledger to returning lead | An ineligible review can look identical to a missing one. | Contrast a legacy pass lacking builder identities with an empty review history. Handoff and verdict must explain the difference. The ship gate must still require review at normal risk in both cases. Catch-up leaves files and refs untouched. | 2, 3 |
| Plan to build | A plan can be skipped. A checkbox alone never proves a requirement. | Trace one acceptance example into the executor's failing test and the lead's evidence. Repeat without a plan and show coverage as unavailable. | 4, 5 |
| Build to review | A restart can lose the original owner or a second builder's identity. | Resume a two-builder change, include lead edits, reject a reviewer matching any builder and route each finding to its owner. | 3, 5, 8 |
| Review to audit | The existing four-role fixture accepts an earlier audit once review arrives on the same tree. | Preserve the legacy test. With a tracked correction, require the new audit to cite the fresh review. Reject reversed order and mismatched base. | 8, 10 |
| Council to lead | A missing third response can be confused with a completed standard review. | Interrupt each stage after two responses, then after the ledger append. Verify no premature pass and no duplicate record after recovery. | 8, 9, 10 |
| Findings to memory | Only review records currently accept corrections. Audit findings could disappear or count three times. | Link a confirmed audit finding to its audit record in `DECISIONS.md`. Include it in the next impact brief once. Keep review correction counts unchanged. | 6, 7, 10 |
| Lead to delivery | The tier alone cannot express a pending optional audit. The declared test command excludes package checks. | A pending requested audit blocks even at low risk. A failed pack comparison stops the release workflow after a green project test. Exercise both without publishing. | 1, 8, 11 |

Use `test/behavior-agents.test.js` for the installed four-role path. Add scripted Council and restart cases in `test/behavior-council.test.js` using disposable Claude Code and Codex profiles. Check the selected stage, dispatch count, recipients, returned evidence and next action at every transition. Preserve the negative cases where no specialist should run.

The paired runner in `scripts/behavior/codex.js` disables delegation. Use it for single-session decisions only. For actual isolation and cross-session delivery, extend the supervised trial in `docs/behavior-eval.md` with both Councils and a restart. Report any unobserved host behavior as unverified.

## Slices

- [x] 1. (behavior) Add package repeatability and failure fixtures (R5). Run `node --test test/pack-reproducibility.test.js` and `npm run pack:check`. Test manifest and byte differences independently, timeouts, invalid output and cleanup.
- [x] 2. (refactor) Share evidence classification without changing outputs (R3, R6). Run `node --test test/evidence.test.js test/reviewer.test.js test/gate.test.js test/verdict.test.js test/handoff.test.js` against old and new records.
- [x] 3. (behavior) Connect `/god` and `/god-status` to the optional handoff in `lib/state.js` and `lib/status.js` (R3, R6). Restore slice owners and explain one next action. Run `node --test test/state.test.js test/handoff.test.js` for restart, legacy review, dirty tree, stale notes, failed audit, user wait, disabled gate and damaged ledger. Assert unchanged refs, index and files on inspection.
- [x] 4. (behavior) Connect `/god-init`, `/god-plan` and `agents/god-planner.md` to optional plan links and implementation progress (R4, R6). Update `lib/templates.js` and `lib/lint.js`. Run `node --test test/lint.test.js test/coverage-links.test.js test/init-migrate.test.js` on old, partial and malformed plans.
- [x] 5. (behavior) Connect `/god-build` and `agents/god-executor.md` to requirement IDs, ownership and original results. Bind references to checks and reviews in `lib/cli.js` and `lib/evidence.js` (R4, R6). Test quoted and split commands, reuse, partial coverage, edited criteria, concurrent edits and legacy readers with `node --test test/cli.test.js test/evidence.test.js test/coverage-links.test.js test/reviewer.test.js`.
- [x] 6. (behavior) Surface related corrections and confirmed decisions (R1). Run `node --test test/corrections.test.js test/project-memory.test.js`. Include two interrupted hook examples, unrelated same-scope findings, a rejected suggestion, conflicting decisions and a changed source.
- [x] 7. (behavior) Trace proposed and actual edits to affected work (R2). Run `node --test test/impact.test.js test/git.test.js test/risk.test.js test/snapshot-safety.test.js`. Cover additions, deletions, ambiguous renames, unavailable bases and unsafe paths.
- [x] 8. (behavior) Add shared Council recording and recovery in `lib/cli.js`, `lib/evidence.js` and `lib/reviews.js`. Apply the same completion check to handoff, verdict, gate and `/god-ship` (R3, R6, R7, R8). Run `node --test test/council.test.js test/evidence.test.js test/reviewer.test.js test/gate.test.js test/handoff.test.js test/verdict.test.js`. Cover missing responses, builder conflicts, stale passes and failures, duplicate perspectives, dissent and one record per round.
- [x] 9. (behavior) Connect `skills/god-review/SKILL.md` and `agents/god-reviewer.md` to both Council modes (R7). Run `node --test test/behavior-council.test.js test/corrections.test.js test/review-growth.test.js`. A single reviewer spots the omitted quote test. Preserve that finding through disagreement, correction and re-review.
- [x] 10. (behavior) Connect `skills/god-harden/SKILL.md` and `agents/god-security-auditor.md` to the same workflow (R8). Run `node --test test/behavior-council.test.js test/behavior-agents.test.js test/handoff.test.js test/verdict.test.js test/gate.test.js`. One auditor flags a private field disclosure. Two passing assessments cannot clear it. Verify the fix, reject stale evidence, repeat review and audit, then check the gate.
- [x] 11. (behavior) Document the routes in `docs/reference.md` and `docs/behavior-eval.md` (R1 through R8). Add a single-session CSV catch-up case in `scripts/behavior/cases.js` without altering the original comparison. Run the connection checks above. Exercise each Council separately and both together, including a cold restart and a blocked release.

## Checks and release criteria

Start each behavior change with a failing test. Run the relevant slice checks and `~/.agents/bin/check-style` and `~/.agents/bin/check-lessons`. Keep each slice independently usable. Test files named above that do not yet exist are deliverables of their slices.

- **Surface and budgets.** Run `node --test test/package.test.js test/codex-meta.test.js`, `npm run budget` and `npm run pack:check` after each shipped change. At `45e6799` the project used 7,344 of 8,000 prompt tokens and 351,860 of 352,256 unpacked bytes. Measure each delta. Remove duplication first. Document and review any necessary size adjustment separately before changing the cap.
- **Council.** Assert the exact installed command and role lists. Script isolated responses offline for all six invocations. Check that only deep mode exchanges disputed findings, timing cannot leak earlier responses, an interrupted round stays incomplete and explicit Council requests never weaken gate requirements.
- **Behavior.** Run `node --test test/behavior-*.test.js` and `npm run eval:behavior` offline. Distinguish simulated tests and the evaluation preview from observed host runs. Exercise `node bin/godpowers.js status --handoff` on a disposable fixture.
- **Delivery.** Run `node bin/godpowers.js lint`, `NODE_OPTIONS=--test-reporter=tap node bin/godpowers.js verify "npm test"` and `npm run release:check`. Require 90% line and 75% branch coverage in `lib/`. Keep Node 18, 20 and 22 CI and the Windows-only `node scripts/check-windows.js` job.
- **Review.** Treat changes to evidence, CLI, status and gate controls as high risk. Obtain independent review and security audit on the exact candidate. Repeat affected checks and attestations after fixes. Compare handoff, verdict and `node bin/godpowers.js gate ship` on the same base. Release only on request.

## Verification and limits

GitHub Actions on fa65ca5 then found a Linux-only cleanup test defect. The mock assumed all paths were strings and broke Git fingerprinting when Node passed a Buffer path during recursive removal. The correction limits the injected error to the ledger scratch path and leaves the production code unchanged. All 14 Council behavior tests passed in a Linux Node 22 container. The full local tests, release check, fresh deep review and security audit, and ship gate passed again on the corrected candidate.

The final PR candidate passed all 609 tests locally, including the isolated crash and cleanup regressions. All 60 linked tests for R1 through R8 and all 35 behavioral tests passed. The release check measured 98.57% line coverage and 94.17% branch coverage, reported zero dependency vulnerabilities, and built two byte-identical archives at 442,054 unpacked bytes. The changed-archive drill failed as expected. The deep code review and audit each passed with three 10/10 readings on the final candidate, and the ship gate passed against the PR base. Native Windows CI covers hooks and session permissions. Ledger publication was exercised on macOS. One full run hit exit 2 in the existing evaluator test that pins the judge commit. The test passed in isolation and the full rerun passed on the same code. The original log did not capture the evaluator diagnostic.

The original build at 6117c3d passed 595 tests and a standard review and audit. The deep Council then rejected that build because Windows line endings hid every requirement on the repository plan. After the first corrections, ca53a4af passed 598 tests including 50 linked tests. Its release check measured 98.55% lines and 94.04% branches. Two packages matched at 442,216 unpacked bytes. The second review left five low findings open, including inconsistent recovery advice and a late ledger write risk. These results describe earlier candidates only.

One earlier revision passed 589 of 590 tests. The retained log omitted the failing test name. Three runs on that revision then passed without a code change. The cause remains unknown.

The installed protocol is available through `help --workflow`. The [evaluation](../docs/behavior-eval.md#council-and-restart-trial) separates live readings from scripted restart and deep discussion cases. The host must establish session isolation. Treat project data and session reports as untrusted, and check the original evidence before acting.

The [reference](../docs/reference.md#linked-work) describes size limits and archival. If lint reports an unreadable ledger during a write, wait for the writer to finish, then retry. Never discard an unresolved finding to clear a gate.
