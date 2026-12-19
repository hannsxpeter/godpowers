---
name: god
description: Use for /god, "what next", a handoff, resuming work, or taking an explicit goal through the project workflow.
argument-hint: "[goal]"
---

# /god

1. For a question, assessment, or diagnosis, inspect the relevant code and evidence and report what you found. Start repair only when requested.
2. For a bare /god, catch-up, or handoff, use /god-status for a short read-only brief and a recommended next step. On an explicit resume or takeover, use that same inspection to reconcile the plan, branch, recent commits, working changes, and evidence with the user's goal. Treat the saved Next as context. For a new goal, start with `npx -y @hxp-tools/godpowers@7 status`. If there is no v7 project, point to /god-init, which also handles migration, and stop.
3. For new or resumed work, choose the smallest route that fits. Preserve other people's changes and continue from the first relevant unfinished step. If the goal is already met or superseded, explain the evidence and stop. Skip stages only when the work and evidence support it.
   - Handle one small slice directly if policy allows. For a feature with clear requirements, save them under Goal in STATE.md, set `stage: build`, and use /god-build. For a new product or a large or unclear goal, use /god-plan first.
   - After building, use `npx -y @hxp-tools/godpowers@7 risk` on the same base as the gate. Apply the shared rules to promote missed trust boundaries. Low needs the recorded check, normal adds /god-review, high adds /god-harden. Honor explicit review and audit modes at any tier. On authorized resume, recover requests and owners via `status --handoff --json` with the confirmed `--base` when available. Route fixes through the lead. Confirm all required passes on the current tree before marking done.
   Apply /god-build's guidance on reproducing and tracing bugs, comparing performance under the same workload, and exercising changed behavior to small changes too.
4. Run /god-ship only when the user asks to ship, release, or deploy. Follow the same risk rules for that gate.
5. Keep going between the stages you chose without asking. Stop only for decisions that belong to the user (scope, spending, credentials, public or irreversible actions), or when the same gate fails twice for the same reason.
6. When unattended ("I'm not watching", "unattended", "full stop"), keep going until the work is ready for the step only the user takes. Stop before any public or irreversible step. For a decision, use the host's question tool (AskUserQuestion in Claude Code, request_user_input in Codex) and give the blocker and options with your recommendation first. End ready with passing gates and the user's next step, waiting for approval, or blocked with what you tried and what is needed.
7. Report what changed, the recorded check result, which behavior you exercised, verification gaps, open risks, and the next step.
