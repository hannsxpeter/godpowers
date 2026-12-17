---
name: god
description: Use for /god, "what next", a handoff, resuming work, or taking an explicit goal through the project workflow.
argument-hint: "[goal]"
---

# /god

1. For a question, assessment, or diagnosis, inspect the relevant code and evidence and report what you found. Start repair only when requested.
2. For a bare /god, catch-up, or handoff, use /god-status for a short read-only brief and a recommended next step. On an explicit resume or takeover, use that same inspection to reconcile the plan, branch, recent commits, working changes, and evidence with the user's goal. Treat the saved Next as context. For a new goal, start with `npx -y @hxp-tools/godpowers@7 status`. If there is no v7 project, point to /god-init, which also handles migration, and stop.
3. For new or resumed work, choose the smallest route that fits. Preserve other people's changes and continue from the first relevant unfinished step. If the goal is already met or superseded, explain the evidence and stop. Skip stages only when the work and evidence support it.
   - For one low-risk slice with no trust boundary, make the change and run `npx -y @hxp-tools/godpowers@7 verify "<verify command>"`. Refresh STATE.md if the stage, risks or saved next step changed.
   - For a feature, use /god-plan, /god-build, then /god-review. If the request already supplies the requirements, skip /god-plan. Put the goal and requirements under Goal in STATE.md, set `stage: build`, and build from them. Run /god-harden if `npx -y @hxp-tools/godpowers@7 risk` returns high or the change crosses a trust boundary it misses, such as auth, secrets, untrusted input, money, or data deletion.
   - For a new product or a large or unclear goal, use /god-plan in full, /god-build, /god-review, and /god-harden.
   Apply /god-build's guidance on reproducing and tracing bugs, comparing performance under the same workload, and exercising changed behavior to small changes too.
4. Run /god-ship only when the user asks to ship, release, or deploy. Its gate follows the risk tier, so run /god-harden first only if the gate asks for a security record.
5. Keep going between the stages you chose without asking. Stop only for decisions that belong to the user (scope, spending, credentials, public or irreversible actions), or when the same gate fails twice for the same reason.
6. When unattended ("I'm not watching", "unattended", "full stop"), keep going until the work is ready for the step only the user takes. Stop before any public or irreversible step. For a decision, use the host's question tool (AskUserQuestion in Claude Code, request_user_input in Codex) and give the blocker and options with your recommendation first. End ready with passing gates and the user's next step, waiting for approval, or blocked with what you tried and what is needed.
7. Report what changed, the recorded check result, which behavior you exercised, verification gaps, open risks, and the next step.
