---
name: god-harden
description: Use for /god-harden, "security review", or before a public release. OWASP security pass.
---

# /god-harden

1. Before running the audit yourself or assigning a subagent, run `npx -y @hxp-tools/godpowers@7 fingerprint` on its own. Save the printed hash in the audit brief. Stop if capture fails. Cover trust boundaries, untrusted inputs, applicable OWASP Top 10 (2025) categories, dependency audits, and committed secrets. Use a local build where possible. Give a delegated auditor the product form, entry points, and verify command. Say which model and effort you picked and why, then pass both explicitly. Never let it inherit yours. Use a capable model at high effort for auth, money, personal data, or internet-facing input, and a faster model at lower effort for a small internal tool.
2. Findings read `severity: what, where, how to reproduce`. Critical means exploitable now (data exposure, auth bypass, code execution). High is exploitable with effort, medium is a defense-in-depth gap, low is hygiene.
3. Fix criticals and highs with regression tests. Run `npx -y @hxp-tools/godpowers@7 verify "<verify command>"`, then audit the changed code with a fresh capture. List remaining findings under Risks in STATE.md with their severity.
4. Paste the saved hash literally: `npx -y @hxp-tools/godpowers@7 record harden --pass --expect-tree "<saved hash>" --summary "<what was checked, counts by severity>"`. Start a new round if the hash is lost or the worktree changed. Add `--reviewer "<reported model>"` if delegated and known. Use `--fail` while a critical is open.
5. When no critical risk is open, set `stage: ship` in STATE.md if the user asked to ship, otherwise `stage: done`.
