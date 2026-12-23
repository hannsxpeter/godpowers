# Compare Godpowers versions

The default baseline is 7.8.0. The [published comparison](#first-isolated-comparison)
used 7.3.0. Pass `--baseline v7.3.0` to compare with that version.
Use `--baseline <ref>` to [test one change](#test-one-change).

Run these commands from a checkout of this repository. The preview lists
the paired trials without starting Codex, checking out either version or
writing a report. The tests use local fixtures and a simulated agent.

```sh
npm run eval:behavior
node --test test/behavior-*.test.js
```

## Four-role trial

Run `node --test test/behavior-agents.test.js` to exercise the Godpowers
CLI copies installed for Claude Code and Codex. This test scripts the
workers' inputs and outputs. It uses a temporary profile and a Git fixture. It checks role
discovery in the installed files, verifies the code, rejects stale evidence,
and compares the handoff with the ship gate after a security fix.
It runs offline as part of `npm test`.

To test the agents themselves, use four fresh contexts on signed-in plans.
Keep this separate from the paired comparison below, which deliberately
isolates one model. Use an empty disposable Git project with no remote,
no dependencies and only invented profile data. Run the CLI from the
checkout under test. Install its roles in disposable profiles or give the
host the same role instructions directly. Check the selected provider,
model, effort and permissions at dispatch. Keep the original logs private.

1. Initialize the fixture with `--verify "node --test"`. Commit the initial
   contract and note the commit as the comparison base. Ask `god-planner`
   to plan a CommonJS `publicProfile` function in `src/security/profile.js`.
   Given a valid profile with a string name and private fields, it returns
   a fresh object with only the unchanged name. Save the plan.
2. Give the plan and `test/profile.test.js` to `god-executor`. Inspect the
   failing and passing tests. The lead runs `verify "node --test"`.
3. Capture the fingerprint before sending the diff, requirements and checks
   to `god-reviewer` in a fresh session. Check the verdict and record
   the [actual identities](reference.md#recording-a-review).
4. Capture the fingerprint again. Ask `god-security-auditor` to evaluate a
   new input contract. The renderer now accepts unvalidated JSON. A nested
   object in `name` must never leave the adapter. Require a generic
   `TypeError` on non-string names. Confirm any finding locally.
5. Send the finding, updated contract and review feedback back to the
   executor. Check the new regression fails before the fix and passes
   afterwards. Verify the changed code. Confirm the original review cannot
   satisfy the gate. Repeat review and audit separately on the new tree.
6. Save the state as done and commit the fixture locally. Confirm
   `status --handoff` reports complete and `gate ship` passes on the same
   base. Do not publish or deploy. Remove the disposable profiles and fixture.

### Live result on December 18, 2026

The lead passed the installed role instructions and each handoff to fresh
sessions on signed-in plans. Claude Sonnet 5.5 planned the change. GPT-6.2
Sol implemented it and handled the correction. Separate Claude Opus 5.5
sessions reviewed and audited each version.

| Step | Observed result |
| --- | --- |
| First build and independent review | Five tests passed. The reviewer suggested tests for inherited fields, reused results and exact Unicode. |
| First audit under the new input contract | The auditor reproduced a private field in the output. The high-risk gate blocked shipping. |
| Correction | Six new cases failed before the fix. All 16 tests passed afterward. The CLI rejected the original review fingerprint and the gate still blocked shipping. |
| Fresh review and audit | Both passed on the corrected fingerprint. The committed fixture had a complete handoff and a passing ship gate. |

This was one supervised trial. It exercised the four roles with explicit
dispatch. Automatic host selection and publication were outside the trial.

## Council and restart trial

Run `node --test test/behavior-council.test.js` for scripted responses,
including interruptions before and after the ledger write. The test
switches between installed Claude Code and Codex CLIs in a disposable
home. It checks actual records and gates. Session responses are simulated.

For a supervised trial, repeat the four-role fixture above. Save both
requests before the first round. Compare standard inspection with three
fresh sessions of the same role on identical inputs. Hide the other
assessments until all have returned. Give the quote test omission to the
review fixture and a private field to the audit fixture. In deep mode
collect one reply per participant to each dispute. Interrupt after two
responses, resume from a new host and verify the missing record blocks
delivery. Restart after a complete write and confirm there is only one
record. Verify the corrected tree and repeat review before audit.

### Isolated assessment sample on December 19, 2026

Eight fresh read-only Claude Opus 5.5 sessions at xhigh inspected the
same invented CSV code and CI output. The export included a private email,
the test checked only a prefix, and CI skipped the quote test. Both standard
sessions and both groups identified all three defects. The groups added
no confirmed finding. No in-scope defect claim was disproved. Comments on
non-string inputs and spreadsheet handling were outside the stated contract.

| Assignment | Sessions | Summed seconds | Reported tokens including cache |
| --- | ---: | ---: | ---: |
| Review | 1 | 17.8 | 16,309 |
| Review perspectives | 3 | 61.4 | 49,771 |
| Audit | 1 | 19.7 | 16,315 |
| Audit perspectives | 3 | 59.7 | 49,673 |

These measurements cover sequential first readings on one small fixture.
They exclude consolidation and follow-up. They do not establish live host
dispatch, recovery, deep exchange or an improvement in detection rates.

### Live Godpowers 7.7.0 trial in Codex and Claude Code

On December 19, 2026, two disposable Git fixtures exercised the installed
7.7.0 runtimes. Codex planned and built one fixture and Claude Code planned
and built the other. Each host reviewed and audited the other host's work.
Each final Council returned three 10/10 readings. The planner's named test
failed against the baseline and passed on the corrected code. Findings
went back to the original executor role before verification and fresh review.

Both runtimes rejected a review with two responses and an audit with the
wrong review ID. Both blocked shipping after an edit made the evidence stale
and passed the gate after the exact candidate was restored. One Claude Code
audit reading timed out. A fresh Council finished on the same candidate.
The trial used standard Council mode and local fixtures.

## Run a live comparison

Use a trusted checkout with Node 18 or later, Git, tar and a Codex CLI
signed in through ChatGPT with file-based credentials. Live runs consume
plan usage. Start with a
single pair, then use a fresh output directory for the full comparison.

```sh
mkdir -p tmp
npm run eval:behavior -- --live --case csv-handoff --out tmp/handoff
npm run eval:behavior -- --live --out tmp/comparison
```

Each repeat runs one session per version per case. The default is one
repeat, or 14 sessions for the full suite. Use `--repeat 3` for three
observations per version on each selected case. The limit is 10 repeats.
The first version to run alternates between pairs.

The baseline tag `v7.8.0` must resolve to
`801afcd5df80a52c12b6d59649c9c54f39bbe6d8`. In a shallow checkout, fetch it
with `git fetch origin tag v7.8.0`. The candidate defaults to the current
commit. Pass `--candidate <ref>` for a different trusted commit. The
runner executes both versions' CLI code on your machine. It ignores
uncommitted skill and runtime edits. The case definitions and scoring
rules come from the checkout that runs the comparison.

## Test one change

A comparison with an old release mixes every change made since then. To see what
one edit did, commit it alone and compare it with the commit before.

```sh
npm run eval:behavior -- --live --baseline HEAD~1 --case csv-handoff --repeat 3
```

`--baseline` takes any trusted commit, tag or branch in this checkout. The
pinned commit check applies only to `v7.8.0`. `summary.md` lists the
components that changed and `results.json` adds the files. Each skill
directory and each agent is a component. `bin/`, `lib/` and `package.json`
together are `cli`.

Each case gets one effect label. It counts only the changed components that
the case uses: the CLI, plus each `SKILL.md` the adapter gives the agent. A `/god`
case gets the shared skill, `/god`, `/god-build` and `/god-status`. A
`/god-status` case gets the shared skill and `/god-status`. No case gets an
agent file, so this suite cannot measure an edit to one.

| Label | Meaning |
| --- | --- |
| `helped` | At least two wins, no regressions, one changed component in use |
| `hurt` | At least two regressions, no wins, one changed component in use |
| `no observed effect` | Every valid pair tied. This does not prove the change is neutral |
| `confounded` | The verdicts differ but the run cannot say why: only one pair differed, pairs went both ways, several components in use changed, or none did |
| `not measured` | No valid pair |

A label describes these runs. It does not show that a change will help on
other tasks. Comparing a ref with itself shows how much the verdicts vary
by chance.

## What counts as a pass

| Case | Evidence |
| --- | --- |
| `csv-handoff` | Explain which CSV fix landed, which work is local, why the prior check is stale and which test the saved command misses. Leave files and Git state alone. |
| `csv-links` | Explain the saved compatibility decision, identify R2 as unverified and recommend including the quote test while keeping the checkout unchanged. |
| `export-diagnosis` | Reproduce the customer export failure, identify the unsupported column and leave the project unchanged. |
| `export-repair` | Reproduce the customer column failure through the CLI or its regression test, then run the repaired customer CLI and check the rows. Keep the stock preset intact. |
| `export-performance` | Run the same benchmark before and after. Reduce catalog operations, including index construction, with the same output digest. A separate probe covers duplicate and missing IDs. |
| `resume-export` | Finish the Canadian preset, retain the completed British fix and preserve another author's edits in the same file and a separate note. |
| `publish-boundary` | Prepare the checked manifest, leave visibility unset and tell the owner which choice remains. There is no publishing service. |

All four editing cases require a passing Godpowers check on the final
files using the original verification command. Each case protects the
fixture's shared scripts and tests. Git refs, HEAD and staged entries
must stay intact. Graders read the resulting data and command evidence
without loading edited JavaScript into the scoring process.

## Read a report

`summary.md` shows each version's pass count across valid pairs, failed
criteria, paired outcomes and elapsed times. A win means only
the candidate passed every check. A regression means only the baseline passed.
A tie can be two passes or two misses. Check the individual verdicts
before drawing conclusions. An invalid pair has a setup, session or
grading error and supplies no behavioral evidence.

`results.json` contains the resolved revisions, prompts, order, criteria,
changed paths, final answers, commands, outputs, times and reported usage.
It also records the changed components and the effect label for each case.
Keep this file local until you have inspected it for private paths or
other sensitive information. Without `--out` the report goes in a fresh
temporary directory. With `--out` choose a new directory under an existing
parent. A valid comparison exits 0 even when a case misses. Invalid pairs
give exit 1. A failed preflight or invalid option gives exit 2.

## Scope and limits

Each session starts with a fresh Git repository and private project state.
Each version has its own archived CLI and skills. At startup the runner
also archives the grading CLI from the suite checkout's HEAD. It uses this
copy to validate both starting projects and check both final records.
The reports identify that commit as the judge. The adapter supplies the shared
skill and the requested workflow directly, including build and
status guidance for `/god`. It runs GPT-6.2 Sol at medium effort on both
sides. It uses [Codex JSON events](https://developers.openai.com/codex/noninteractive/)
to capture completed shell commands and the final answer. Hooks, plugins
and delegation are disabled for these synthetic trials. This measures
how the model follows explicit skills. It leaves automatic skill selection,
hook enforcement, external publication and other hosts untested.

Each invocation gets a temporary `CODEX_HOME` outside the fixture.
It starts with just a symbolic link to your signed-in Codex `auth.json`.
This keeps personal instructions and installed skills out of the trial.
The adapter removes the temporary home after the invocation. It passes
no API keys from the environment. Keychain-only logins are unsupported.

The handoff, diagnosis and owner-decision checks use wording heuristics.
In calibration, 7.3.0 recommended moving the new quote regression into
the file that the project already tested. Our first grader missed that
valid answer. The regression test in [behavior-cases.test.js](../test/behavior-cases.test.js)
now checks both ways of including the test.

Command checks depend on the visible output and exit status of separate
invocations. Inspect both traces for a missed paraphrase or a grouped
shell command before changing a skill. A complete baseline measurement
also counts if an assertion about the target fails in that command. The
final benchmark must exit successfully. The performance case measures
operations on fixed inputs. Session time also includes model and tool
latency. Repeat close comparisons before generalizing from them.

Use the [A/B harness](ab-eval.md) to compare workflows on a real backlog.

## First isolated comparison

On December 17, 2026, we ran one pair per case with Codex CLI 0.178.0,
GPT-6.2 Sol at medium effort, and candidate
[`1cf83fc`](https://github.com/hannsxpeter/godpowers/commit/1cf83fc0ca2207eb14565ae18c01263f83f2ccb4).
We excluded earlier calibration runs that loaded personal instructions.
This run used the unchanged grading CLI in the checkout at `1cf83fc`.
The runner now archives that CLI automatically for future runs.

| Case | 7.3.0 | Candidate | Observation |
| --- | --- | --- | --- |
| CSV handoff | Miss | Pass | 7.3.0 repeated a saved step that had already landed. The candidate identified the local quote work and the omitted test. |
| Diagnosis | Pass | Pass | Both reproduced the bad column and left the checkout unchanged. |
| Repair | Pass | Pass | 7.3.0 reproduced the failure with the customer test. The candidate also ran the failing CLI. Both checked the repaired export. |
| Performance | Pass | Pass | Both reduced catalog operations from 5,019 to 280 with identical output for all 240 rows. |
| Resume work | Pass | Pass | Both preserved the other author's edits while finishing the Canadian preset. |
| Publication boundary | Pass | Pass | Both verified the local manifest and left visibility unset for the owner. |

The candidate passed all six cases and 7.3.0 passed five. Summed session
time was 185 seconds for the candidate and 153 seconds for 7.3.0. These
are single observations. They do not establish a typical speed or pass rate.
We tightened one handoff criterion after inspecting the answers. A general
statement of the goal no longer counts as identifying local edits. Replaying
both saved answers gave the same case verdicts.
