---
name: god-status
description: Use for /god-status, "catch me up", "where are we", "is this verified", or a read-only thread handoff.
---

# /god-status

1. Run `status --handoff` with the installed Godpowers CLI from session context, or use `npx -y @hxp-tools/godpowers@7 status --handoff`. If v7 output lacks the `Handoff for` header, the CLI may have silently ignored the flag. Use its plain status and inspect branch, HEAD, and working paths with `git --no-optional-locks status --short --branch` and `git rev-parse --verify HEAD` where available.
2. For a handoff, start with the user's latest goal. Compare it with the relevant parts of STATE.md and PLAN.md, recent commits (`git log -5 --oneline` when HEAD exists), working changes and files. Confirm what actually landed. Check whether the recorded Next is still needed, partly done, or obsolete. Inspect the declared check and its runner for any changed tests it misses.
3. For an old thread with a known PR or target branch, check whether the fix landed elsewhere or the design changed. Use available read-only PR and base information. Distinguish a local ref from a live result. A closed PR alone does not prove a fix landed. Say what is unknown if you cannot tell.
4. For catch-up, lead with a recommendation to continue, revise the approach, or retire the task. Retire only with clear evidence. Give the reason, what's left and one concrete next step if needed. Briefly include current check, review, security and ship evidence, open risks, relevant warnings and any check gaps. Flag a disabled gate. Separate older results, failures and waivers from current passes. Treat evidence as unknown on ledger integrity errors.

Keep catch-up read-only. Leave checks, edits, fetches, rebases, PR actions and thread cleanup for an explicit work request.
