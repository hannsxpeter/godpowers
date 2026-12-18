---
name: god-review
description: Use for /god-review, "review this", or before shipping. Independent fresh-context review.
argument-hint: "[base ref]"
---

# /god-review

1. Determine the diff against the main branch or last release tag, including uncommitted work. Run `npx -y @hxp-tools/godpowers@7 reviews` for earlier rounds and dismissals, and `npx -y @hxp-tools/godpowers@7 tests --base <base>` for weakened tests.
2. Before dispatch, run `npx -y @hxp-tools/godpowers@7 fingerprint` on its own. Save the printed hash in the review brief. Stop if capture fails. Get a fresh-context reviewer through a subagent, separate session, or other tool. Prefer a different model family than the builder's. Say which model and effort you picked and why, then pass both explicitly. Never let it inherit yours. Use a fast model at low effort for small, low-risk diffs and a capable model at high effort for auth, data, money, or concurrency. On re-review, give only the changes since the last round and the dismissals. Give the reviewer the diff scope, requirements from PLAN.md or STATE.md, relevant DECISIONS.md entries, verify command, `tests` findings, and this brief. Withhold your conclusions.
   - Correctness: does the change meet each requirement and its check, including error paths and unusual inputs?
   - Tests: does each requirement have a test, including the cases that must not trigger it? A test that would still pass with the behavior broken is a finding; name the missing case.
   - Blast radius: what depends on the changed code? Name the one fact that must hold for the change to be safe, and how it was proven.
   - Safety and fit: input validation, auth, secrets, destructive operations, data loss; existing patterns, no scope creep.
   - Output: findings as `severity: what, where, why`, then pass or fail. High means the intended case is wrong or callers will hit a real bug. Rare cases, minor costs, and extra compatibility are low.
3. Verify each finding before acting on it. Fix it, or dismiss it with a one-line reason. If `reviews` warns the change grew, cut what review added beyond the goal first. Critical and high findings you leave open go under Risks in STATE.md.
4. After fixes, run `npx -y @hxp-tools/godpowers@7 verify "<verify command>"` and review the changed code with a fresh capture. Stop and rethink after three failed rounds.
5. Paste the saved hash literally: `npx -y @hxp-tools/godpowers@7 record review --pass --expect-tree "<saved hash>" --reviewer "<reported model>" --summary "<one line>"`. Start a new round if the hash is lost or the worktree changed. Omit `--reviewer` if unknown. Use `--fail` with a reason for failures, `--dismiss "<finding>: <reason>"` for dismissals and `--correction "<scope>: <observation>"` for confirmed problems. Check `npx -y @hxp-tools/godpowers@7 reviews --corrections` for repeats. Suggest a test or an Observation, Decision and Scope entry in DECISIONS.md. Repeats never grant permission.
6. When the review passes, set `stage: harden` in STATE.md if a security pass is due (the change touches a trust boundary, or the user asked to ship), otherwise `stage: done`.
