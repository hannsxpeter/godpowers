---
name: god-review
description: Use for /god-review, "review this", or before shipping. Independent fresh-context review.
argument-hint: "[base ref] [--council [--deep]]"
---

# /god-review

For explicit `--council` only, follow `npx -y @hxp-tools/godpowers@7 help --workflow` before dispatch. Use three isolated sessions of the role below. Reject `--deep` alone. Preserve the other stage's mode. Record once with `--round-stdin`.

1. Inspect the diff including uncommitted work. Use the same `--base "<base>"` for `risk`, `reviews`, `tests`, recording and the gate when available. Otherwise use the requirements and report comparison limits. Check prior rounds, dismissals and weakened tests with `npx -y @hxp-tools/godpowers@7 reviews` and `npx -y @hxp-tools/godpowers@7 tests`.
2. Default to a fresh, read-only `god-reviewer` under user and project policy. Require a fresh session separate from every builder, including the lead if they wrote code. It may share their provider and model. Check presets. Use a compliant host agent or session as fallback. For a subagent, explain model and effort and pass both explicitly. Never let it inherit yours. Report unverified identities or independence as blockers.
3. Before dispatch, run `npx -y @hxp-tools/godpowers@7 fingerprint` on its own. Save the printed hash in the review brief. Stop if capture fails. Brief the exact diff, requirements, relevant decisions, verify command, original check results and test guard findings. For a reviewer without shell access, share relevant history and run requested probes on that tree. Share their original output. Withhold conclusions. On re-review, supply the delta and dismissals. Cover correctness, test and verification gaps, failure paths, blast radius, safety and fit. Request `severity: what, where, why`, verdict and provider/model/effort.
4. Verify findings. Send fixes to the same builder. For inspected requirements with tokens, repeat `--covers TOKEN`. Explain dismissals. Cut out-of-scope changes first if `reviews` warns of growth. Track open critical and high findings under Risks. After fixes, rerun `npx -y @hxp-tools/godpowers@7 verify "<verify command>"` and re-review with a fresh fingerprint. Rethink after three failed rounds.
5. The lead records the literal saved hash with `npx -y @hxp-tools/godpowers@7 record review --pass --expect-tree "<saved hash>" --builder "<provider/model/effort>" --reviewer "<provider/model/effort>" --summary "<one line>"`. Repeat `--builder` for each distinct builder provider/model/effort. Start a new round if the hash is lost or the worktree changed. Record failures with `--fail` and a reason, dismissals with `--dismiss "<finding>: <reason>"`, and confirmed problems with `--correction "<scope>: <observation>"`. Check `npx -y @hxp-tools/godpowers@7 reviews --corrections` for repeats. Suggest a test or record the observation, decision and scope. Repeats grant no permission.
6. Reapply risk rules. Set `stage: harden` for high risk or a pending explicit audit. Otherwise, once required passes are current, use `stage: ship` if shipping was requested or `stage: done`.
