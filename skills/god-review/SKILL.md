---
name: god-review
description: Use for /god-review, "review this", or before shipping. Independent fresh-context review.
argument-hint: "[base ref]"
---

# /god-review

1. Inspect the diff including uncommitted work. Use the same base for `risk`, `reviews`, `tests`, recording and the gate. Pass `--base "<base>"` if it exists. With no base, scope the review from the requirements and report comparison limits. Check earlier rounds, dismissals and weakened tests with `npx -y @hxp-tools/godpowers@7 reviews` and `npx -y @hxp-tools/godpowers@7 tests`.
2. Default to a fresh, read-only `god-reviewer` under user and project policy. Require a provider different from every builder, including the lead if they wrote code. Use a compliant host agent or separate session as fallback. Follow shared preset checks. For a subagent, explain your model and effort choices and pass both explicitly. Never let it inherit yours. If identities or independence cannot be verified, report a blocker.
3. Before dispatch, run `npx -y @hxp-tools/godpowers@7 fingerprint` on its own. Save the printed hash in the review brief. Stop if capture fails. Give the reviewer the diff scope, requirements, relevant decisions, verify command, original check results and test guard findings. Withhold your conclusions. On re-review, give the delta and dismissals. Ask for correctness and test gaps (including failure paths), blast radius, safety and fit. Ask for findings as `severity: what, where, why`, a verdict, and provider/model/effort.
4. Verify findings. Send accepted fixes to the same builder and dismiss others with reasons. If `reviews` warns of growth, cut changes beyond the goal first. Record open critical and high findings under Risks. After fixes, re-run `npx -y @hxp-tools/godpowers@7 verify "<verify command>"` and re-review with a fresh fingerprint. Rethink after three failed rounds.
5. The lead records the result. Paste the saved hash literally: `npx -y @hxp-tools/godpowers@7 record review --pass --expect-tree "<saved hash>" --builder "<provider/model/effort>" --reviewer "<provider/model/effort>" --summary "<one line>"`. Repeat `--builder` for each distinct builder provider/model/effort. Start a new round if the hash is lost or the worktree changed. Use `--fail` with a reason, `--dismiss "<finding>: <reason>"` for dismissals and `--correction "<scope>: <observation>"` for confirmed problems. Check `npx -y @hxp-tools/godpowers@7 reviews --corrections` for repeats. Suggest a test or record the observation, decision and scope. Repeats grant no permission.
6. Apply the shared risk rules again. Set `stage: harden` for high risk or a pending explicit audit. Otherwise set `stage: ship` if shipping was requested, or `stage: done`, once required passes are current.
