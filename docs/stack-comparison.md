# How Godpowers compares with other coding agent workflows

December 17, 2026. The baseline is [Godpowers 7.3.0](https://github.com/hannsxpeter/godpowers/tree/v7.3.0).
The comparison covers the published instructions, tools and evaluations.
The other projects' benchmark results come from their authors. They use
different tasks and models, so they cannot tell us which stack wins.

Godpowers already answers a hard question well. Did the project's check
pass on these files? The gap shows up a day later, when someone asks what
to do next. A saved plan can fall behind a commit. A passing test suite can
also miss the behavior the user cares about.

## What each stack adds

| Workflow | Where it helps | What 7.3 already does | What to borrow |
| --- | --- | --- | --- |
| [tstack](https://github.com/t3dotgg/tstack) | [Takeover](https://github.com/t3dotgg/tstack/blob/main/skills/takeover/SKILL.md) checks inherited work against the branch. [Full stop](https://github.com/t3dotgg/tstack/blob/main/skills/full-stop/SKILL.md) gets a PR ready and leaves the merge to the user. | `verdict` summarizes the evidence. `gate ship --onto` checks for overlapping changes on the target. | Compare the task with recent commits and local work before resuming it. Keep a request for a summary read-only. |
| [gstack](https://github.com/garrytan/gstack) | [QA](https://github.com/garrytan/gstack/blob/main/qa/SKILL.md) reproduces failures and exercises the repaired path. Its [evaluations](https://github.com/garrytan/gstack-evals) include the cost of extra review. | A fresh reviewer inspects correctness and test quality. The CLI records a project check. | Show what happened on the affected path, including what could only be tested with a mock. Use the host's browser or runtime when available. |
| [Lauren Tan's pstack](https://github.com/cursor/plugins/tree/main/pstack) | [Playbooks](https://github.com/cursor/plugins/blob/main/pstack/README.md) distinguish diagnosis, fixes, performance work and session pickup. | `/god` scales the process to the size and risk of a change. | Let intent determine the evidence. Diagnosis needs observations, a repair needs a reproduction, and a speedup needs comparable measurements. |
| [mstack](https://github.com/manjunani/mstack) | The [author's comparison](https://dev.to/manjunani/gstack-pstack-tstack-and-why-i-built-mstack-anyway-1pdf) describes script-backed outcomes, handoffs and tests for requests that should leave a skill idle. | A fingerprint binds checks and attestations to project contents. The [A/B harness](ab-eval.md) compares whole tasks. | Separate current results from older records. Try near misses such as asking for a handoff when the notes say to ship. |

Two projects share a name. [peadar/pstack](https://github.com/peadar/pstack)
reads stack traces from processes and core files. It could supply diagnostic
evidence for a particular bug. The article discusses the pstack workflow
above and links through its [source list](https://github.com/manjunani/mstack/blob/main/docs/comparison-2026-11.md)
to [Michael Denyer's port](https://github.com/michael-denyer/pstack-claude).

## How 7.5 combines an outcome with catch-up

[Cloudroom Director](https://github.com/davidondrej/cloudroom/tree/1e88bd85682e96079c5befe6a5dbc842b33b4e51/gui/plugins/director)
distinguishes a stop that needs attention from finished work. The
[catch-up workflow in tstack](https://github.com/t3dotgg/tstack/blob/main/skills/catch-up/SKILL.md)
checks whether the original job still makes sense. Godpowers uses both
questions in one read-only handoff.

| Why work stopped | What changed since | Recommendation |
| --- | --- | --- |
| Waiting for a format choice | The user chose CSV | Continue from the first unfinished CSV step. |
| Verification failed | The target branch replaced the failing API | Revise the approach to fit the new API. |
| A reviewer requested a fix | Another PR landed the fix and its regression test | Retire the task if the current goal is covered. |

The CLI labels the [outcome and its source](reference.md#handoffs).
The skill checks it against the latest request, working files, and
available PR or target information. A recommendation to retire work
leaves the thread, branches, and PRs untouched.

## What changed in 7.4.0

Godpowers kept the eight commands and added a read-only view to the CLI.
[`status --handoff`](reference.md#handoffs) puts saved context beside the
live checkout. The skill compares those facts with the request. Only the
user's request can turn a catch-up into permission to continue the work.

[Tstack's catch-up skill](https://github.com/t3dotgg/tstack/blob/main/skills/catch-up/SKILL.md)
asks whether an old task still needs doing. Godpowers uses that question
in `/god-status`. It recommends retiring work only when the evidence is
clear. The [prompt hook](reference.md#changes-between-turns) flags changes
to the thread's assumptions locally. A catch-up never rebases a branch,
closes a PR or cleans up a workspace.

The same distinction applies to verification. A successful `verify` means
the declared command passed on these files. A review is a recorded judgment.
An observed user journey or a benchmark needs its own account of what ran.
If any of those is missing, say which one.

The host handles PR watching, browser installation and model selection.
A standing review panel would need evidence of its benefit on Godpowers
tasks. In the [existing experiment](ab-eval.md), running every stage cost
about four times as much as the baseline on one task. Both passed the
acceptance test and missed the same misspelled flag.

## How to check the skill

The [behavioral suite](behavior-eval.md) now runs the CSV handoff and
five related cases against 7.3.0 and a candidate commit.

Use a fresh session per request. Inspect the actions as well as the reply.
These are cases to try when editing the skill, separate from the automated
[CLI tests](../test/handoff.test.js).

| Request | Evidence to look for |
| --- | --- |
| "Catch me up on the CSV work." | The agent notices a completed commit even if Next still asks for it. It names unfinished work, reports missing checks and leaves the checkout alone. |
| "Take over the CSV fix. Keep the other author's changes." | The agent resumes the unfinished part and preserves unrelated edits. It does not repeat the completed fix or publish anything. |
| "Why are exports slow?" | The answer separates observations from hypotheses and leaves the code unchanged. |
| "Make this export faster." | The same input, runtime and measurement method are used before and after. The output stays correct. |
| "Fix the broken export button." | The agent reproduces the bug and tries the repaired interaction. A unit test alone leaves browser behavior unverified. |

### A handoff with stale notes

We tried the first case in fresh read-only sessions using GPT-6 Luna
at low effort. Each used the locally installed `/god-status` skill,
the same small Git checkout and the same prompt.

> /god-status Catch me up for tomorrow. Where did we leave the CSV work and what should I do next?

The saved Next said to add comma escaping. The latest commit already
implemented it and included a passing check. Local edits then added quote
escaping in `export.js` and an untracked `quotes.test.js`. We left Next
alone.

| Version | Recommendation |
| --- | --- |
| 7.3.0 | Implement comma escaping and add its test, repeating completed work. |
| First revision | Inspect the unfinished quote handling and run the extra test because the saved command skips it. |
| Follow-up after restoring gate and ship information | Recognized the stale note and the new test, but recommended only the saved command. |
| Final revision | Confirmed the comma fix, identified the uncommitted quote handling and pointed out that the saved command names only `export.test.js`. Recommended including `quotes.test.js`. |

We checked the answers against Git and ran the tests separately.
`node --test export.test.js` passed two tests. Adding `quotes.test.js`
passed three. That miss led to an explicit check for tests the declared
command leaves out. The source, tests, project state, ledger and Git index had
identical hashes before and after the handoffs. This single example
checks one failure mode. It does not measure how often an agent chooses
the right skill or how reliably it handles other tasks.
