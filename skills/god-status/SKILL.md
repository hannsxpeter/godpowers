---
name: god-status
description: Use for /god-status, "where are we", "is this verified", or a read-only project handoff.
---

# /god-status

1. Run `status --handoff` with the installed Godpowers CLI from session context, or use `npx -y @hxp-tools/godpowers@7 status --handoff`. If v7 output lacks the `Handoff for` header, the CLI may have silently ignored the flag. Use its plain status and inspect branch, HEAD, and working paths with `git --no-optional-locks status --short --branch` and `git rev-parse --verify HEAD` where available.
2. For a handoff or next-step request, read the relevant parts of STATE.md and PLAN.md if present. Inspect recent commits with `git log -5 --oneline` when HEAD exists, plus working changes and relevant files. Confirm completed work in those commits or files. Check whether the saved goal and stage still fit the user's request, the branch, and the work you found. Treat Next as context even if it sounds reasonable. Inspect the declared check and its test runner to see whether changed tests are included. Call out any gaps and account for them in the proposed next step. Leave checks for the work that follows the handoff.
3. Briefly report what is settled, what is in progress or unresolved, current check, review, security and ship evidence, and open risks. Say if the gate is off. Recommend a next step for a handoff. Distinguish older evidence, failures, and waivers from a pass on the current code. Treat evidence as unknown when the ledger has integrity errors. Mention relevant warnings and the command to inspect or resolve them. Keep the handoff read-only, including the state files and evidence ledger.
