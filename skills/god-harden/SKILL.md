---
name: god-harden
description: Use for /god-harden, "security review", or a high-risk gate. OWASP security pass.
argument-hint: "[--council [--deep]]"
---

# /god-harden

For explicit `--council` only, follow `npx -y @hxp-tools/godpowers@7 help --workflow` before dispatch. Use three isolated sessions of the role below. Reject `--deep` alone. Preserve the other stage's mode. Record once with `--round-stdin`.

1. Apply shared risk rules on the same base as review and ship. Before a high-risk audit, require a current project check and any required review. Explicit audits can run at any tier.
2. Default to a fresh, read-only `god-security-auditor` under user and project policy. Use a read-only host agent or session as fallback. Verify presets and auditor independence from builders before dispatch. For a subagent, explain model and effort and pass both explicitly. Never let it inherit yours. Use a capable model at high effort for auth, money, personal data or internet-facing input.
3. Before dispatch, run `npx -y @hxp-tools/godpowers@7 fingerprint` on its own. Save the printed hash in the audit brief. Stop if capture fails. Brief the product form, entry points, exact diff, verify command and original check results. If shell is unavailable, supply original results from git history searches, dependency audits and requested defensive probes on that tree. Cover trust boundaries, untrusted inputs, applicable OWASP Top 10 (2025) categories, dependencies and committed secrets. Use a local build if possible. Request `severity: what, where, supporting evidence`, gaps, verdict and provider/model/effort.
4. Send fixes to the same builder with regression tests. Rerun `npx -y @hxp-tools/godpowers@7 verify "<verify command>"`, get fresh independent /god-review on the fixed tree, then audit it with a fresh fingerprint. Keep the audit pending throughout. Track open findings under Risks in STATE.md. For a correction save both requests using `help --workflow`. Cite the fresh review ID in the new audit. Record `--fail` while critical or high findings remain.
5. The lead records the literal saved hash with `npx -y @hxp-tools/godpowers@7 record harden --pass --expect-tree "<saved hash>" --reviewer "<provider/model/effort>" --summary "<checks and counts by severity>"`. Start a new round if the hash is lost or the worktree changed. Report an unknown auditor identity as a blocker without a PASS.
6. Confirm current required passes before changing stage. Set `stage: ship` when shipping is requested, otherwise `stage: done`.
