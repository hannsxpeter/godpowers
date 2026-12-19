---
name: god-plan
description: Use for /god-plan, "plan this", or before building a feature or product. Writes PLAN.md.
argument-hint: "[goal or change]"
---

# /god-plan

Match the plan to the work. If the request lists requirements, use only the goal, requirements with "Done when" checks, and slices. Use every section for new products.

1. Read STATE.md, PLAN.md, DECISIONS.md and relevant code. Plan small changes directly. For large or unfamiliar work, default to a fresh `god-planner` under user and project policy. Use a read-only host agent or separate session as fallback. Check presets and permissions. For a subagent, explain model and effort and pass both explicitly. Never let it inherit yours. Brief the goal, scope and known decisions. Supply relevant git history if shell access is unavailable. The lead writes the plan from the draft and assumptions.
2. Write `.godpowers/PLAN.md` with these sections:
   - `## Goal`: who it is for and what success looks like.
   - `## Requirements`: `- R1: <requirement>. Done when: <observable check>.` Checks must be runnable by a test or person.
   - `## Non-goals`: out of scope.
   - `## Design`: relevant structure, data, interfaces and failure handling with real paths.
   - `## Slices`: ordered thin end-to-end slices, `- [ ] 1. (behavior|refactor) <slice>: <how it is verified>`. One concern per slice. Separate refactors from behavior and leave the project working after each slice.
   - Optional `## Links` per `help --workflow`. Keep IDs stable. Preview impact with `status --handoff --proposed-path <file>` per path and brief the builder on gaps.
   - `## Open questions`: only those that change the plan, with a decision owner.
3. Append lasting choices (stack, data model, external services, trade-offs) to DECISIONS.md as `## YYYY-MM-DD: <decision>` with one line each for Context, Decision and Why. Never edit old entries. Append a new decision to supersede one.
4. Put known risks in STATE.md, set `stage: build`, and name the first slice under Next.
5. Run `npx -y @hxp-tools/godpowers@7 lint` and fix any errors.
6. Ask the user only about open questions that block the first slice.
