---
name: god-build
description: Use for /god-build, "build it", "implement the plan", or continuing work in progress. Builds test-first.
argument-hint: "[slice or change]"
---

# /god-build

1. For investigation, report the findings and proposed fix. Build only when the user asks for a change or to resume one. On resume, reconcile STATE.md, PLAN.md, and the live checkout using /god-status. Preserve other people's changes. Take the user's named slice or requirements, or the first applicable unchecked slice in the plan. If no such slice exists and the change is substantial, use /god-plan.
2. Handle small slices directly when allowed. For larger work, default to a fresh `god-executor` per slice under user and project policy. Use a host agent or separate session as fallback and check presets as in Godpowers. For a subagent, explain your model and effort choices and pass both explicitly. Never let it inherit yours. Brief the slice, IDs, owned paths, acceptance checks and verify command. Save owners and builders for resume per `help --workflow`. Keep fixes with the same builder. Collect changed files, original test results and actual provider/model/effort for review. Builders leave project state, evidence and delivery to the lead.
3. Implement and verify each slice.
   - For a bug, reproduce the failure and trace it to its cause before fixing it. For performance, measure a baseline and repeat the same workload under the same conditions after the change.
   - Write or extend a test that fails for the intended reason, then make it pass with the smallest change that fits the existing code. Keep behavior changes and refactors in separate slices. Never weaken, skip, or delete a test to get green.
   - Run targeted tests directly. If STATE.md declares `fast`, review its command and scripts, then run `npx -y @hxp-tools/godpowers@7 fast --expect '<exact template>'` after the slice. Exercise the changed behavior through its real entry point. For visible changes, use a browser when relevant and available.
   - Compare actual impact with the plan via `status --handoff --json`. Replan changed criteria. Link focused tests with `verify --covers TOKEN --claim "observed behavior" "<test command>"` before ticking the slice. If it completes a saved Next item, move that result to Now and record what remains in STATE.md.
4. Record lasting choices in DECISIONS.md as you make them. If a design choice turns out wrong, record the new decision and adjust the remaining slices.
5. When every slice is done, the lead records the project check on the final code with `npx -y @hxp-tools/godpowers@7 verify "<verify command>"`. Fix and re-run until it passes. Follow the shared risk routing. Set `stage: review` when review is due, or `stage: done` when current low-risk checks pass and no audit is pending.
6. Report what changed, the recorded project check, the behavior you exercised, and any verification gaps.
