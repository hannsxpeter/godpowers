---
name: god-status
description: Use for /god-status, "catch up", "catch me up", "where are we", "is this verified", or a read-only thread handoff.
---

# /god-status

1. Run `status --handoff` with the installed Godpowers CLI from session context, or use `npx -y @hxp-tools/godpowers@7 status --handoff`. Include `--base "<base>"` for the requested comparison ref or confirmed Handoff base. If v7 output lacks the `Handoff for` header, the CLI may have silently ignored the flag. Use its plain status and inspect branch, HEAD, and working paths with `git --no-optional-locks status --short --branch` and `git rev-parse --verify HEAD` where available.
2. Start with the user's latest goal. Compare STATE.md and PLAN.md with recent commits (`git log -5 --oneline` when HEAD exists), working changes and current files. Confirm what landed, including work others delivered in its place. Look for renamed APIs and removed paths. Check what remains of the recorded Next and whether the declared check and its runner cover the changed tests.
3. For a known PR or target branch, inspect available read-only PR and base evidence. Identify local refs and live results by source. A closed PR alone is insufficient proof of delivery. Report what you could not verify.
4. Use the outcome, reason, and source to explain why work stopped, when known. Recorded outcomes come from the optional STATE.md `outcome` and `reason` fields. Use them, the suggested action, and saved Next as context. Recheck a recorded wait or blocker against any later user reply, current files, and available PR or target facts before asking again.
5. Separately decide whether to continue, revise, or retire. Retire only with clear evidence that the latest goal is met or the work was superseded. Lead with the recommendation, link the known PR, and keep remaining work brief. For a live blocker, give one decision or next step with your recommendation. Include current check, review, security and ship evidence, open risks, relevant warnings and gaps. Flag a disabled gate. Identify older results, failures and waivers. Treat evidence as unknown on ledger integrity errors.

Use `--json` for owners, decision sources, impact, coverage and pending modes. Explain missing identities and stale links. Never treat saved work as dispatch authority.

Keep catch-up read-only in every client, including T3 Code. Checks, edits, fetches, rebases, PR actions, settling or cleaning up threads, messages to others, and approval actions require separate authorization.
