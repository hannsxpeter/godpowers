---
name: god-ship
description: Use for /god-ship, "ship it", "release", or "deploy". Release gate and checklist.
---

# /god-ship

Check `status --handoff` with the confirmed `--base` if available. Report coverage gaps and honor requested modes. Check package reproducibility where declared.

1. Apply the shared risk rules before the gate, including any promotion for a missed trust boundary. Run `npx -y @hxp-tools/godpowers@7 gate ship` on the same base as risk and review. Add `--base "<base>"` if a base exists and `--onto "<target branch>"` when shipping from a branch. If the target moved, reconcile and verify again. Fix failed checks, route missing review to /god-review, and run /god-harden when current security evidence is required or explicitly requested. Show any `tests` warning before shipping.
2. Make sure the release path fits the project, and add what is missing:
   - Build and deploy are repeatable from a clean checkout, and the tested artifact is the one released.
   - Rollback is written down and has been tried once.
   - A health check exercises a real dependency, not just an open port.
   - Errors are captured, and one or two signals tied to the goal are visible (for example, sign-up success rate).
   - Release notes or a changelog entry, in the project's style.
3. Recheck the gate after any edits. Paste `npx -y @hxp-tools/godpowers@7 verdict` on the same base unedited into the PR description or published notes. Publishing, production deploys, tags, and announcements are public or irreversible. Ask before each one unless the user already asked for it in this session.
4. After shipping, run the health check against the live target and record it: `npx -y @hxp-tools/godpowers@7 record ship --pass --summary "<version, where, health result>"`.
5. Retire the entire completed Handoff. Set `stage: done` (or `plan` for the next goal) and summarize what shipped.
