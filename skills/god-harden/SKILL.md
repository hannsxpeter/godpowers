---
name: god-harden
description: Use for /god-harden, "security review", or a high-risk gate. OWASP security pass.
---

# /god-harden

1. Apply the shared risk rules on the same base as review and ship. Verify the project check and any required review are current before a high-risk audit. An explicit audit can also run at lower tiers.
2. Default to a fresh, read-only `god-security-auditor` under user and project policy. Use a read-only host agent or separate session as fallback. Check presets and auditor independence from builders before dispatch. For a subagent, explain your model and effort choices and pass both explicitly. Never let it inherit yours. Use a capable model at high effort for auth, money, personal data or internet-facing input.
3. Before dispatch, run `npx -y @hxp-tools/godpowers@7 fingerprint` on its own. Save the printed hash in the audit brief. Stop if capture fails. Give the auditor the product form, entry points, relevant diff, verify command and prior evidence. Cover trust boundaries, untrusted inputs, applicable OWASP Top 10 (2025) categories, dependencies and committed secrets. Use a local build where possible. Ask for findings as `severity: what, where, supporting evidence`, coverage gaps, verdict, and provider/model/effort.
4. Send fixes to the same builder with regression tests. Re-run `npx -y @hxp-tools/godpowers@7 verify "<verify command>"`, get fresh independent /god-review on the fixed tree, then audit that tree with a fresh fingerprint. Keep the audit pending through those steps. Track remaining findings under Risks in STATE.md. Record `--fail` while a critical or high finding remains unresolved.
5. The lead records the result. Paste the saved hash literally: `npx -y @hxp-tools/godpowers@7 record harden --pass --expect-tree "<saved hash>" --reviewer "<provider/model/effort>" --summary "<checks and counts by severity>"`. Start a new round if the hash is lost or the worktree changed. If the auditor's identity is unknown, report the blocker without a PASS.
6. Confirm current required passes before changing stage. Set `stage: ship` when shipping is requested, otherwise `stage: done`.
