# Decisions

Append-only. Newest last. To change a decision, add an entry that supersedes it.
## 2026-09-26: Cut Godpowers to a small core in 7.0
Context: 6.4 shipped 124 commands, 41 agents, and 1.35 MB of prompt files. Frontier models plan and review well without them, and the author's own usage had moved to the state files.
Decision: Keep 8 commands and 4 agents. Move enforcement into hooks and the CLI. Leave 6.x available as godpowers@6.
Why: Less prompt text costs fewer tokens on every call, and checks in code hold regardless of which model runs.

## 2026-09-26: Build the fingerprint with read-only git commands
Context: The first design staged files into a temporary index, which writes blobs to .git. A live Codex run showed that its workspace-write sandbox keeps .git read-only, so evidence could not bind to code there.
Decision: Hash files from `ls-files --stage`, `diff-files`, and `ls-files --others`, using git blob hashes, and write nothing.
Why: Works in sandboxes, and cannot corrupt a repository.

## 2026-09-26: Register hooks in settings files, not only through a plugin
Context: Claude Code plugins namespace commands (/godpowers:god), and Codex reads hooks from ~/.codex/hooks.json.
Decision: The npm installer merges three hook entries into ~/.claude/settings.json and ~/.codex/hooks.json, touching only its own entries. A plugin manifest is offered as an alternative for Claude Code.
Why: Short command names and one install path for both hosts the author uses.

## 2026-09-26: Skills call the CLI through npx -y godpowers@7
Context: Skills are plain files shared across hosts and cannot know where the CLI was copied.
Decision: Use `npx -y godpowers@7` in skills; hooks use the absolute path of the installed copy.
Why: Works on every host with Node, pinned to the major version so the evidence format stays compatible.

## 2026-09-26: Run only the stages a goal needs, and always size subagents
Context: The first A/B run on a real feature found the full plan, build, review, harden, and ship pipeline as correct as plain Codex at about 4x the cost, with review, harden, and ship taking 55-60% of the tokens; one of two reviewers silently inherited the session's model at xhigh.
Decision: /god gives a feature a plan, a build, and one fresh-context review, adds /god-harden only for trust-boundary changes, and runs /god-ship only on request. Skills require the agent to set every subagent's model and effort itself.
Why: Pay for process only where it changes outcomes; the ship gate still demands a security record before any release.

## 2026-09-26: Skip the plan for specified requests and record the check once per build
Context: With proportional stages the A/B task still cost about 2.4x plain Codex. The main thread made about 25 tool calls against 11, mostly bookkeeping: a plan for a request that already listed its requirements, and 9-12 test runs, several recorded through the CLI after each slice.
Decision: /god skips /god-plan when the request already lists its requirements, and /god-build runs targeted tests directly and records the project check once, on the final code.
Why: Every extra call resends the whole context, and the Stop hook and ship gate only need one passing record for the final code.

## 2026-09-27: Make subagent sizing its own step
Context: Across the 8 A/B runs since skills first asked for sizing (two each at a38c592, 902d024, 9a9ab58, and a5641cb), the reviewer inherited the session's model and effort in 2 and got only an effort in 1; the inherited xhigh reviewer used about 2.4x the input tokens of a sized one.
Decision: Before starting any subagent, the agent says which model and effort it picked and why, then passes both explicitly in the call that starts it.
Why: Naming the choice turns a buried clause into a step, and a skipped choice becomes visible in the transcript. Not yet measured.

## 2026-11-08: Reuse a passing check instead of running it again
Context: `verify` ran the command every time, even when a passing record of the same command already matched the exact code.
Decision: `verify` returns the latest passing record of the same command on the same tree without running it; `--force` runs it anyway.
Why: The fingerprint already proves nothing changed, so a second run costs time without adding evidence. Environment drift is the caller's to rule out with `--force`.

## 2026-11-08: Judgment records survive documentation edits, check records do not
Context: A README typo after review voided the review and security records for the ship gate, although the stop gate already treated documentation-only edits as safe.
Decision: Records also store a fingerprint over non-documentation files. Review, harden, and ship records match on it; verify and waive records still match only the whole tree. A `docs:` setting in STATE.md defines documentation, or turns the exemption off.
Why: A person or reviewer judged the code, which did not change. A test suite can read documentation (this repository's does), so checks stay bound to everything.

## 2026-11-08: Scale the ship gate to the risk of the change since the last release
Context: The ship gate demanded a review and a security record for every release, including documentation-only ones, which spends review on low-risk work.
Decision: `godpowers risk` classifies the change since the latest `v*` tag as low, normal, or high from its paths. The ship gate needs a check for low, a review for normal, and a security record as well for high. Without a base the tier is high.
Why: Attention should follow blast radius, not apply equally to every change. Unknown means high, so the gate only relaxes when the CLI can see what changed.

## 2026-11-08: Do not register a hook that runs the repository's fast check
Context: A per-edit hook could run the STATE.md `fast` command automatically.
Decision: Godpowers ships `godpowers fast` and documents a hook users can add to their own settings, but its installer does not register one.
Why: An installed hook would run a command any cloned repository declares, without a permission prompt. Godpowers runs repository commands only when the agent or user calls the CLI.

## 2026-11-09: Drop judgment carry-forward; pass changed files as arguments
Context: Three Codex review rounds kept finding gate bypasses in the features that relax a gate from repository-controlled input: review records carried across edits through a policy-bound `code` fingerprint, and `{files}` spliced into shell source (escaped quotes, then backticks). Each patch opened a new edge.
Decision: Supersedes "Judgment records survive documentation edits, check records do not". Review, harden, and ship records match the exact tree again, as in 7.0. The `docs:` setting only decides the stop gate's documentation allowance and the low tier, using the stricter of the baseline and current policies. `{files}` becomes `"$@"` and the file names are passed as arguments to `sh -c`, so they never enter shell source; Windows does not support `{files}`. An unusable `risk:` glob or an unreadable baseline policy keeps the strictest requirement, and records without the exact-command identity no longer satisfy gates.
Why: Removing the attack surface is sounder than another patch round. Re-recording a review after a documentation edit is cheap; a gate that a repository can talk its way past is not.

## 2026-11-09: The docs setting can only narrow the built-in documentation rule
Context: The first review of the redesign found custom `docs:` globs still widening what counts as documentation (instruction files through `docs: *.md`), and a malformed STATE.md dropping its own restrictions.
Decision: A path is documentation only if the built-in rule says so, it is not an instruction file or high-risk path, and, when `docs:` lists globs, one of them matches. A STATE.md with validation errors, at the baseline or in the working tree, gives no documentation allowance and a high tier. The ship gate blocks outside git.
Why: A setting a repository controls should only be able to make a gate stricter. That closes the remaining class of findings by construction instead of one case at a time.

## 2026-11-09: Adopt checkable ideas, not an automated pull request workflow
Context: Some agent skills automate the pull request lifecycle: a review loop with GPT Sol, a three-model council, a PR watcher script, and unattended merging.
Decision: Take what the CLI can check or what costs a few tokens: a verdict block printed from the ledger, the reviewer on review records, review-growth and base-drift warnings, trigger-style descriptions, Codex skill metadata, and unattended-run guidance in /god. Do not adopt council, the pr-wait watcher, unattended merging, or the PR comment and filing skills.
Why: Code over prose, and use what the host provides. Hosts already watch pull requests, three reviewers per round triples review cost with no evidence it pays (docs/ab-eval.md), and merging is the user's irreversible step.

## 2026-11-23: Instructions use the scoped package @hxp-tools/godpowers
Context: The unscoped `godpowers` npm package belonged to a deleted npm account and can no longer be published, so `npx -y godpowers@7` would never reach 7.3.0.
Decision: Supersedes the decision that installed instructions and the AGENTS.md note call `npx -y godpowers@7`. They now call `npx -y @hxp-tools/godpowers@7`, kept in one constant (`NPX_SPEC` in lib/paths.js). The command stays `godpowers`. Notes written by 7.0 to 7.2 are still recognized, and `godpowers init` on an existing 7.x project refreshes only the text between the markers when it names the old package.
Why: The old spec is orphaned. Recognizing old notes keeps existing projects from carrying a dead command, without touching anything outside the markers.


## 2026-11-23: Warn about an old AGENTS.md note instead of rewriting it
Context: The previous entry said `godpowers init` refreshes an AGENTS.md note that names the unscoped package. Review found the write could follow a substituted symlink or hard link, a stray begin marker could pair with a later block and erase text between them, and /god-init stops on an initialized project before init runs.
Decision: Supersedes the refresh clause of the previous entry. `init` on a 7.x project changes nothing. `godpowers status` and `godpowers doctor` print a read-only warning when AGENTS.md at the project root is a regular file that still contains `npx -y godpowers@7`, and the user replaces the line by hand. Old notes are still recognized when cleaning. The scoped `npx -y @hxp-tools/godpowers@7` is what the AGENTS.md note uses and the fallback in skills; Claude Code and Codex installs substitute the path of the installed CLI instead.
Why: A warning cannot corrupt a file or follow a link, and the one line is easy to fix by hand.

## 2026-12-17: Preserve both paths of the November evidence ledger
Context: In abf640a, records 44 and 54 both name record 43 as their parent. The first 53 rows match v7.1.0. The second path continues through the 7.4.1 release.
Decision: Keep rows 1 through 43 and 54 onward active. Preserve the ten other rows unchanged in `.godpowers/archive/v7.1.0/evidence-44-53.jsonl.gz`. They are excluded from active statistics.
Why: This keeps every original digest and local signature intact. To reconstruct the 111 rows at abf640a, insert the decompressed archive after active row 43 and stop after active row 101. The original SHA-256 is `c6275883d8663f453258b2612b76cd1f2a8028266ba3ec2be7fcec21b88613fe`.

## 2026-12-17: Treat the Grok Build rename as a compatibility fix
Context: The requested patch release is 7.4.4. Grok Build imports the existing Claude Code hook and uses the same rules and agents as Cursor.
Decision: Ship the hook fix and the two spelling aliases in 7.4.4. Keep the cursor runtime key, --cursor flag and .cursor paths.
Why: Both new names select an existing installer. Users can upgrade in place without moving files or registering a second host.

## 2026-12-18: Check the fingerprint captured before a review
Observation: A delayed review of one version could pass the ship gate for a later edit at the same HEAD.
Decision: Require a fingerprint captured before work starts for every new passing review or security record, including unnamed reviewers. Keep existing ledger records readable.
Scope: Godpowers review and security attestations in 7.5 and later.

## 2026-12-18: Use the existing provider installs in T3 Code
Observation: T3 Code loads skills from the provider chosen for a thread.
Decision: Let --t3 select the Claude Code and Codex installers. Leave T3 settings and the provider's trust choices alone.
Scope: Godpowers installation for T3 Code.

## 2026-12-18: Require the new pass argument in 7.5.0
Observation: Scripts and older skills using the floating @7 CLI omit --expect-tree. Accepting those passes could certify edits made after the review.
Decision: Make a compatibility exception for the 7.5.0 safety fix. Require a new review if the original fingerprint was lost. Tell users to update their skills and scripts before recording new passes.
Scope: New passing review and harden records only. Existing evidence remains readable.

## 2026-12-18: Install native OpenCode profiles
Observation: Flat files under ~/.opencode passed doctor even though standalone OpenCode could not discover them.
Decision: Write skill directories and Markdown subagents in the active profile. Check their contents and verify discovery with OpenCode in isolated homes.
Scope: OpenCode global and project installs. Leave provider settings and other hosts alone.

## 2026-12-18: Deliver project context in Grok Build
Observation: Grok Build 2.0.15 invokes the startup and prompt hooks but drops their context. Either hook can run first.
Decision: Queue a brief flag and fixed field labels per project and session. Reserve the full brief for the first eligible shell call, even after a text-only turn. Stop starts a new turn, so limit its fallback to fixed status and reminders. Preserve denials and verification feedback.
Scope: Imported Claude hooks with a matching Grok event and session on systems with private POSIX turn storage.

## 2026-12-18: Identify an active Grok hook by its open pipe
Observation: A process ID can be reused while a 7.5.3 lock still names its former owner. A timeout also cannot distinguish a dead process from a paused one.
Decision: Hold a private pipe reader for the duration of the lock. Recover only when a nonblocking probe proves that the reader has gone. Give the new protocol its own marker key.
Scope: Grok Build turn markers on POSIX hosts. Preserve the native Claude Code and Codex markers and all Stop baselines.

## 2026-12-18: Require declared identities on new review and security passes
Context: The tree fingerprint alone could not tell a lead whether the reviewer had built the same change.
Decision: Require one declaration per distinct builder and an independent reviewer for a passing review. Require the auditor's identity on a passing audit. Preserve older records as history and require fresh evidence to count a pass. Hosts verify identity and permissions at dispatch.
Why: A caller can report a false identity or omit a builder. The CLI checks the declarations it receives and binds each pass to the reviewed content.
Scope: Godpowers roles, installer defaults and project evidence. Leave personal model and routing preferences to the host.

## 2026-12-18: Recheck a security fix before completion
Context: A security fix invalidates the original review. A saved done stage could still imply completion.
Decision: Use one comparison base and risk policy for handoff, verdict and shipping. Send a fix back to its builder, run the project check, obtain independent review and repeat the audit.
Why: The live four-role trial blocked a stale pass and accepted fresh evidence on the corrected code.

## 2026-12-18: Budget for identity validation and handoff checks
Context: The candidate unpacks to 351056 bytes. Most new bytes come from validating participant declarations and checking the current risk tier.
Decision: Set the unpacked package budget to 344 KiB, leaving 1200 bytes of headroom. Keep all file, prompt, dependency and coverage checks.
Why: The previous three package updates set a narrow margin over measured size. Preserve validation and usage guidance in the shipped CLI.

## 2026-12-18: Check the installed CLI before recording a pass
Context: The published CLI can ignore a new flag. A read-only review host can also block test or audit commands.
Decision: Check the recording CLI's help for --builder. Stop if the command is too old. The lead supplies original check output for the same tree when the host blocks a check. Include the CLI parser among the high-risk paths.
Why: Reviewers must name verification gaps and retain read-only permissions. These changes bring the measured package to 351652 bytes inside the 344 KiB limit.

## 2026-12-18: Use eligible reviews for round counts
Context: A legacy or malformed pass could clear the warning after three unsuccessful reviews even when the ship gate rejected the record.
Decision: Count rounds only from a pass with eligible participant declarations. Preserve the original ledger and historical statistics. Refuse known routing services as providers and compare model names without separator differences.
Why: The host can inspect the selected provider and model, including the auditor's independence. The CLI can check only the supplied declarations. The final package is 351860 bytes under the 344 KiB budget.

## 2026-12-18: Block failed audits and separate inspection from execution
Context: The normal-risk gate warned about a failed audit while handoff blocked. A Claude process in plan mode used Bash to write a fixed temporary path.
Decision: A failed audit on the current fingerprint blocks all tiers. Optional audits remain optional when absent. Limit Claude inspection roles to Read, Grep and Glob. The lead supplies the exact diff, history, command output and any requested probes.
Why: Plan mode alone allowed shell writes. Tool allowlists remove that capability while preserving independent review of the code and evidence.
Compatibility: An older client can record a security pass without an auditor. Ignore that pass when the same code has a failed audit. A new fingerprint needs its own evidence under the existing risk rules.

## 2026-12-18: Release the handoff changes together as 7.6.0
Context: As in 7.5.0, earlier scripts and skills that use the floating @7 CLI can omit required review arguments.
Decision: Keep the 7.x project format and release line. Document the breaking script change and require users to update the CLI and skills together. Keep the gate closed when identities are missing.
Why: The shared major-version install path serves existing projects. An older caller cannot safely attest a pass without identifying the participants. The release check compares npm with a clean tagged checkout because local file permissions can affect archive integrity.

## 2026-12-19: Offer an explicit Council on review and audit
Context: The November 9 decision excluded a standing review panel because it imposed a cost on every change. The user requested both optional modes with eight commands and four agents.
Decision: Supersede only the Council exclusion. Use three isolated readings of the stage's existing role when requested. Keep delivery and all ledger writes with the lead. A requested round adds to the normal gate requirements.
Why: An ordinary review still needs one independent reviewer. A Council can preserve dissent and verify a correction without changing the installed roles.

```godpowers-decision
{"id": "optional-council", "scope": "review/modes", "disposition": "accepted", "reason": "Fresh perspectives can identify dissent. Keep ordinary runs to one session."}
```

## 2026-12-19: Link project context to evidence without weakening verification
Context: Project notes sit outside the repository fingerprint and can change between checking and recording.
Decision: Keep requirement links advisory and bind them to the requirement text and scope. Keep project checks and passes bound to the exact code. Check repeatability in the existing package pipeline.
Why: A plan edit cannot silently confer coverage. Release checks can compare local packages without changing the publishing runner.

```godpowers-decision
{"id": "linked-evidence", "scope": "workflow/coverage", "disposition": "accepted", "reason": "Plan edits must retire obsolete coverage even when the code fingerprint is unchanged."}
```

## 2026-12-19: Budget the optional workflow and its validators
Context: The baseline used 352,243 of 352,256 unpacked bytes. The first integrated build used 439,592 and the bounded ledger read brought it to 440,450. The older cap failed as expected.
Decision: Set the unpacked ceiling to 432 KiB (442,368 bytes). Require all runtime modules and the on-demand protocol in the manifest. Keep the 8,000-token prompt budget and zero production dependencies.
Why: Most growth comes from local validation of links, decisions, evidence and both Councils. The eight skills share one protocol. Release tooling, tests and project data stay outside the package.

## 2026-12-19: Use the same evidence limit for lint and shipping
Context: An inspection over 16 MiB could fail while lint reported a clean ledger. The audit found that this gave the user conflicting advice.
Decision: Accept the compatibility cost for oversized ledgers. Lint and delivery both require a readable regular file within 16 MiB. Give a recovery message. Keep project data and participant reports untrusted. Only the lead can verify inputs and authorize an action within the user's scope.
Why: An unchecked ledger cannot support a pass. Preserve the full original, archive completed history, and keep unresolved findings, active rounds and prerequisite records together. Verify again and obtain fresh passes. Ordinary existing projects need no schema migration.

## 2026-12-22: Let a reviewer share a provider with the builders
Context: The owner directed that each session keep its work on one provider. The CLI refused a pass when a reviewer shared a provider or model with a builder.
Decision: Define independence as a fresh session that built none of the change. Stop comparing reviewer and builder providers and models. Keep the identity format, the builder list and the fingerprint requirements. This replaces the provider and model comparison under "Require declared identities on new review and security passes" (2026-12-18).
Why: The CLI only sees declarations and cannot observe sessions. The host checks the separation, as it already does for audits.
Scope: Review passes and Council assessments. A same-provider review gives up the second opinion of a different model.

## 2026-12-23: Attribute evaluation results to one change
Context: The behavioral suite always compared with 7.3.0, which mixes every later change. The A/B worktree path named the arm to its reviewer.
Decision: Compare with 7.8.0 by default and accept any `--baseline`. Label a case helped or hurt only when two pairs agree, none disagree and one component the case uses changed. Give A/B worktrees random names outside the output directory.
Why: Bundled or single-run differences are confounded. A per-task improvement loop from outside research was considered and excluded because it adds runs to every task and has no ground-truth check.
Scope: Repository evaluation scripts. The shipped CLI, skills and gates are unchanged. Published results keep their 7.3.0 label.

## 2026-12-23: Install for Devin and the current Antigravity folders
Context: Windsurf is now Devin and Gemini CLI is now Antigravity (`agy`). The old installs wrote flat files that neither tool loads as skills, and used tool names that neither documents.
Decision: Add Devin, move Antigravity to `~/.gemini/config`, and keep `--windsurf` and `--gemini` as aliases. Clear Godpowers files from the former folders, but skip linked folders. Use only documented tool names.
Why: Antigravity warns that an unknown tool name can hang a subagent. A project install uses `.agent`, which Antigravity still reads. Codex owns `.agents/skills`, and Devin would load `.agents/agents` with tool names it does not know.
Scope: The installer, `doctor` and their documentation. Other hosts keep their layout.
