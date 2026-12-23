# Changelog

All notable changes to Godpowers will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A failed `verify` prints and records up to 20 failing test names. Long TAP
  output could push them out of the saved text. It reads TAP and Node's spec
  reporter.

### Changed

- The CLI help says that the lead checks reviewer independence in the host.

## [7.9.0] - 2026-12-23

Devin replaces Windsurf and Antigravity replaces Gemini CLI. The files
installed for other hosts are unchanged.

### Added

- `--devin` installs skills and subagents where Devin reads them. `--windsurf`
  now means the same host.
- `--agy` is a short flag for Antigravity. `--gemini` now means the same host.

### Changed

- Antigravity installs into `~/.gemini/config`, the folder that the app and
  `agy` read. The previous `~/.antigravity` and `~/.gemini` copies were flat
  files that `agy` does not load.
- Installing or uninstalling Devin or Antigravity removes the Godpowers files
  that earlier versions put in `.windsurf`, `.gemini` and `.antigravity`, and
  prints the paths. `doctor` lists them until then.
- Roles in both hosts use the host's documented tool names. In Antigravity the
  planner, reviewer and auditor can only read files.
- For every host, the installer lists the old files it removed instead of
  counting them. `doctor --json` names these hosts `devin` and `antigravity`,
  not `windsurf` and `gemini`.
- The gate treats files in `.agent/` and `.devin/` as agent instructions, not
  documentation.

### Upgrade

If you use Windsurf, Devin, Gemini CLI or Antigravity, rerun the installer:
`npx -y @hxp-tools/godpowers@7.9.0 --devin --antigravity --global`. Name only
the hosts you use. Repeat with `--local` in projects that have their own copy.

## [7.8.1] - 2026-12-23

CLI behavior is unchanged. The npm package has updated documentation and
audit role wording. The evaluation changes are in the repository only.

### Added

- `npm run eval:behavior -- --baseline <ref>` sets the version to compare
  against. Reports list the changed components and label each case `helped`,
  `hurt`, `no observed effect`, `confounded` or `not measured`.

### Changed

- The behavioral suite compares with 7.8.0 by default instead of 7.3.0.
- The A/B harness creates each worktree under a random name in the system
  temporary directory, so its path does not name the arm. The guide explains
  how to keep the logs and `.godpowers/` away from the reviewer.
- The README and architecture guide say that the lead checks in the host that
  a reviewer or auditor built none of the change. The CLI checks the format
  and consistency of reported identities. The audit role asks for a session
  separate from every builder and reports when that cannot be verified.
- The reference describes current behavior without old version labels and
  lists more CLI options and hosts. The rollback example uses current versions.

## [7.8.0] - 2026-12-22

### Changed

- A review can pass when the reviewer shares a provider or model with a
  builder. This also applies to Council review and audit participants. The
  reviewer must still be a fresh session that built none of the
  change, which the lead checks in the host. The CLI still requires valid
  reviewer and builder identities. Update the CLI and installed copies
  together. Versions 7.6 and 7.7 ignore such an ordinary pass. Version 7.7
  reports such a Council round as a damaged ledger, which blocks commits.

## [7.7.2] - 2026-12-19

### Fixed

- Write en and em dashes as JSON escapes in Council review and audit ledger
  entries, including deep rounds. The decoded review text, digests and prior
  ledger history stay intact. The ledger size check counts the escaped bytes.

## [7.7.1] - 2026-12-19

### Changed

- Consolidate the Council and linked-work guidance in the reference and
  document the live Codex and Claude Code handoffs for review and audit.
- Update package verification and rollback instructions, clarify when
  recorded evidence goes stale, and archive the historical stack comparison.

## [7.7.0] - 2026-12-19

### Added

- Optional review and audit Councils reuse the four existing roles and eight
  commands. A saved request survives a restart. Tracked audits can require a
  fresh review after a correction.
- Handoffs explain evidence gaps and show project decisions, proposed and
  actual impact, and implementation, exercise, verification and review by
  requirement. Existing projects can keep their current files.
- The release check now compares the manifests and bytes of two local packs.

- Tracked Council rounds restore the saved comparison base on resume. Plans
  with LF or CRLF line endings both retain their requirement links.
- Failed tracked audits withhold private narrative. Ledger writes check for
  external changes before publication, and an interrupted write can leave
  an ignored scratch copy.

## [7.6.0] - 2026-12-18

### Changed

- Review passes now require `--builder` for each distinct builder and
  `--reviewer` for an independent reviewer. Audit passes require the auditor's
  `--reviewer` value. Update scripts and installed skills together. Previous
  passes remain visible in history and need a fresh round to satisfy a gate.
- Delegating skills name their default specialists and check host presets.
  Codex limits write access to the executor. Claude Code gives the planner,
  reviewer and auditor only Read, Grep and Glob. The lead supplies the
  original command output for those roles.
- A failed security audit on the current code now blocks shipping at every
  risk tier. Low and normal risk still allow changes without an audit.
- A security fix returns to the builder, reviewer and auditor. A handoff can
  flag missing review or security evidence against the same `--base` as the
  ship gate. A new offline test exercises this flow across both host installs.
- `status --base <ref>` now exits 2 unless you also pass `--handoff`.
  Earlier versions silently ignored the comparison base.

### Upgrade

- **Breaking change for scripts and older skills.** Older skills that call
  `@7` omit required identity arguments. Update the CLI and skills together
  with `npx -y @hxp-tools/godpowers@latest --claude --codex --global`.
  Omit any host you do not use. For the Claude Code plugin, update
  Godpowers through `/plugin`. Use one installation method per host.
- Before recording a pass, check that `godpowers help` lists `--builder`.
  Keep passing the fingerprint captured before review or audit with
  `--expect-tree`. Older scripts must also supply the identities above.

## [7.5.4] - 2026-12-18

### Fixed

- Grok Build can recover session context and change reminders after a
  hook crashes, even if another process gets its ID. A live hook keeps its
  lock. Refresh the imported hooks with
  `npx -y @hxp-tools/godpowers@latest --claude --global` and restart Grok
  Build. See the [setup guide](docs/reference.md#grok-build).

## [7.5.3] - 2026-12-18

### Fixed

- Grok Build now receives the Godpowers project brief and changed-field
  reminders through a shell hook. For turns without a shell call, a single
  follow-up reports the stage and reminders without quoting saved notes.
  Refresh the imported hooks with
  `npx -y @hxp-tools/godpowers@latest --claude --global`, then restart
  Grok Build in a trusted project. See the [setup guide](docs/reference.md#grok-build).

## [7.5.2] - 2026-12-18

### Fixed

- OpenCode can load all nine skills and four subagents on its own. Run
  `npx -y @hxp-tools/godpowers@latest --opencode --global` and restart
  OpenCode. Use `--local` for one project.
- The installer migrates recognized files from the old flat layout and
  preserves custom profiles. `doctor` checks the native files and reports
  the old layout. Use `doctor --local` to check a project's OpenCode install.

## [7.5.1] - 2026-12-18

### Changed

- The npm README now includes the illustrations from GitHub. It shows how
  a request to export orders as a CSV file moves through planning, coding,
  review and release. The CLI, hooks, skills and agents are unchanged
  from 7.5.0.

## [7.5.0] - 2026-12-18

### Fixed

- A late review or security pass can no longer attach to files edited
  while the reviewer was working, even if HEAD stayed the same.

### Upgrade

- **Breaking change for scripts and older skills.** Run `godpowers fingerprint`
  before starting a review or security audit. Pass the captured value as
  `--expect-tree <hash>` to `record review --pass` or `record harden --pass`.
  If the files changed or you lost the value, start a new review.
  Existing ledger entries still work. Failure and ship commands are unchanged.
- Update the Claude Code plugin through `/plugin` or rerun the installer
  for CLI installations. Skills from 7.4 that call the floating `@7`
  CLI omit the required argument. For T3 Code
  with Claude Code and Codex, run `npx -y @hxp-tools/godpowers@latest --t3 --global`
  and restart the agent session. Add `--claude` or `--codex` for one provider.

### Added

- The `--t3` installer sets up Claude Code and Codex for T3 Code threads.
  It uses the same provider installations as the terminal.
- `status --handoff` reports a reason, suggested next action and source
  for each outcome. Record a pending decision or blocker in `STATE.md`
  with `outcome` and `reason`. A handoff cannot authorize a release.
- When you ask to catch up, `/god-status` checks whether an earlier
  blocker still applies before recommending that you continue, revise
  the approach or retire the work. It keeps the inspection read-only.
- The prompt hook names the fields that changed and flags open critical
  risks. Changing only the state date leaves the next prompt quiet.
- `record review --correction "scope: observation"` saves a verified finding
  with a review. `reviews --corrections` surfaces repeats for a regression
  test or a scoped decision. It leaves policy and project files alone.

## [7.4.4] - 2026-12-17

### Fixed

- Grok Build can load the Claude Code commit hook. The handler starts for
  each Bash command in Claude Code and each terminal command in Grok Build.
  It runs the project linter only for Git commits and known commit aliases.
  Reinstall the Claude Code hooks to replace the incompatible condition.
- The installer and `doctor` now display Grok Build. The new `--grok-build`
  and `--grok` flags share the existing `--cursor` installation.

## [7.4.3] - 2026-12-17

### Documentation

- The npm package, Claude Code plugin and marketplace listing now use the
  same description as the GitHub repository.
- The README explains how Godpowers works and shows how to diagnose a
  problem, request a fix and resume work in a new session.

## [7.4.2] - 2026-12-17

### Fixed

- `/god-init` now shows how to pass the reviewed check to `verify`. The
  executor shows the exact template required by `fast --expect`. For example,
  use `godpowers verify "npm test"` and `godpowers fast --expect 'eslint {files}'`
  in a project configured for those commands.
- Archived ten historical records from a parallel branch of this repository's
  evidence ledger. Both histories retain their original digests. The repair
  clears the warning in this checkout and leaves other projects' ledgers alone.

### Documentation

- Updated the quick start, release badges and upgrade instructions. Rerun
  the installer to refresh the skills and agents in each host.

## [7.4.1] - 2026-12-17

### Changed

- Pass an explicit command to `verify`. For `fast` and `fast --hook`, pass
  `--expect` with the reviewed template, including any `{files}` placeholder.
  Update existing scripts and per-edit hooks before using these commands.
- SessionStart shares one snapshot between the baseline and the project
  brief. Stop checks for invalid notes after a revision change, including
  commits made through wrappers. The commit hook also checks Git aliases.

### Security

- Git snapshots apply built-in conversions with isolated configuration.
  External clean filters, including Git LFS, stay off. Recheck after staging
  if a filter changes the committed representation.
- Git reads use private index copies. If a checkout cannot be fingerprinted,
  `verify` exits before running a check or recording a result.
- Session reminders can use a private fallback if temporary storage is
  unavailable. Windows uses the user profile and CI verifies the inherited permissions.
- Local installs and removals refuse to traverse symlinks. Passing
  `--local` and `--global` together now returns an error.
- Hook commands keep script paths literal. Local and plugin installs
  use the `args` field introduced in Claude Code 2.1.139.
- Session hooks check private storage and write snapshots atomically.
  Git snapshots disable the filesystem monitor.
- Updated the development coverage dependencies and included them in
  the release audit. Only the isolated publishing job can request an npm
  publishing identity.

## [7.4.0] - 2026-12-17

### Added

- A `UserPromptSubmit` hook for Claude Code and Codex alerts the agent when
  the branch, HEAD, target ref or project notes change between prompts on
  macOS and Linux. After reinstalling, review and trust the new hook in
  Codex `/hooks`.
- `godpowers status --handoff [--json]` shows the branch, HEAD, changed paths,
  current evidence and saved next step without writing a handoff file.
- The repository's [behavioral suite](https://github.com/hannsxpeter/godpowers/blob/v7.4.0/docs/behavior-eval.md) compares six
  tasks against Godpowers 7.3.0. `npm run eval:behavior` previews the plan
  offline. Live comparisons require an explicit `--live`.

### Changed

- Session briefs and status label Next as a saved suggestion and warn when
  the last commit left an older state file in place. A read-only catch-up
  checks the checkout and available PR information before recommending
  whether to continue, revise or retire a task.
- `/god` distinguishes catching up from resuming work. Repairs call for
  a reproduction and performance work calls for comparable measurements.
- Codex installs omit `argument-hint` from skill frontmatter so the Codex
  skill validator accepts it. Claude Code keeps its autocomplete hints.

## [7.3.0] - 2026-11-23

The npm package is now `@hxp-tools/godpowers`. The unscoped `godpowers` package
belonged to an npm account that no longer exists, so it stops at 6.3.0. The
command is still `godpowers`, and `.godpowers/`, the install folders, and the
skill names do not change. No behavior change.

### Changed

- Package name `@hxp-tools/godpowers` (`publishConfig.access` is `public`).
  Skills, agents, the AGENTS.md note, hook messages, and the docs now call
  `npx -y @hxp-tools/godpowers@7 ...`. The spec lives in one place,
  `lib/paths.js`. Existing AGENTS.md notes that name the old spec are still
  recognized (not treated as 6.x blocks), and `status` and `doctor` warn about
  them.
- `godpowers status` and `godpowers doctor` warn, read-only, when AGENTS.md
  still runs `npx -y godpowers@7`. `status` checks initialized 7.x projects and
  `doctor` checks the current folder. Neither command rewrites the file, and the
  check refuses a symlinked or non-regular AGENTS.md.
- The publish workflow reads the package name from `package.json` for its
  "already published" check.
- README rewritten as a short tour: install, the quest map (init, plan, build,
  review, harden, ship), the powers, achievements, and the ship gate. The long
  material (project files, gate rules, risk tiers, every CLI command, the
  per-edit hook, limits) moved to `docs/reference.md`.
- Original SVG graphics in `docs/assets/` (not shipped in the npm package).
- `RELEASE.md`, `SUPPORT.md`, and `USERS.md` removed. Release notes live in
  this file and on the GitHub release; support and the honest-status line moved
  into `CONTRIBUTING.md` and the README. The "no recorded production users"
  statement is unchanged.
- This file now summarizes pre-7.0 history instead of repeating it.
- `SECURITY.md` supported versions say 7.x, not 7.0.x.

### Upgrade

```bash
npx -y @hxp-tools/godpowers@7 --claude --codex --global
```

Use your hosts' flags. In Codex, open `/hooks` once if you have not trusted the
hooks. `.godpowers/` is unchanged. Replace `npx -y godpowers@7` with
`npx -y @hxp-tools/godpowers@7` in your projects' AGENTS.md by hand;
`godpowers status` tells you when one still has the old line. Claude Code plugin
users keep `godpowers@godpowers`.

## [7.2.0] - 2026-11-09

Verdicts you can paste, reviews that say who judged and how far the change
grew, a warning when the target branch moved on, descriptions that say when to
use a skill, and unattended runs.

### Added

- `godpowers verdict [--base <ref>] [--json]` prints a block built from the
  ledger and git: the check, review rounds and reviewer, security record, and
  open risks, for pasting unedited into a PR description or release notes. It
  judges evidence exactly like the ship gate, claims no pass while the ledger
  has integrity errors, and exits 0 whatever the evidence says (a bad `--base` exits 2).
- `record review|harden --reviewer "<name>"` stores who reviewed, redacted and
  capped at 100 characters, and never guesses. `reviews` shows it.
- `record review --base <ref>` stores the size of the change against the base
  (default: the latest `v*` tag) in the record's `diff` field. `reviews` and
  `record review` warn when the change grew by more than 25% and at least 20
  lines during review.
- `gate ship --onto <ref>` (default `origin/HEAD`, else `main`) warns, without
  blocking, when the target branch moved on in files this change also touches.
  It never fetches, so it is as fresh as the last fetch.
- Codex installs get `agents/openai.yaml` (display name, short description,
  default prompt) next to each skill's `SKILL.md`.
- `lib/verdict.js` and `lib/drift.js`.

### Changed

- Skill and agent descriptions now say when to use them. The always-loaded
  prompt fell from 957 to 605 tokens, with every trigger phrase kept.
- `/god` covers unattended work: when you are not watching, questions go
  through the host's question tool, and the run ends ready, waiting for
  approval, or blocked.
- Reviews judge severity against the goal and cut what review added beyond it.
  `/god-ship` pastes the verdict and runs the drift check.
- `statusFor` also returns `last`, the attestation record behind each judgment.

## [7.1.0] - 2026-11-09

Faster and more selective verification: cheap local feedback, no repeated
checks on unchanged code, bounded review loops, a check for weakened tests,
and a ship gate that scales with the risk of the change.

### Added

- `godpowers fast [files...]` runs the STATE.md `fast:` command on the given
  files, or on the files changed since HEAD plus untracked files. Every
  `{files}` becomes `"$@"` and the command runs as `/bin/sh -c <script>
  godpowers-fast <file>...`, so file names are arguments and never shell
  source. `{files}` is supported only as a word of its own outside quotes,
  backticks, and `$(...)` (a POSIX quote scanner decides); `"{files}"`,
  `'{files}'`, `x{files}`, a `{files}` after a `#` comment, any command with
  `${`, and the like exit 2 with a message naming the supported form, and the
  hook fails open. Use `{files}` as a plain argument; other shell positions,
  such as a redirection target, are not supported. A very long file list can exceed the
  operating system's argument limit (`E2BIG`); pass explicit files then. Names
  that start with `-` get a `./` prefix, and names with control characters or
  that resolve outside the project through a symlink are skipped. A command
  with `{files}` is not supported on Windows and exits 2 ("declare a command without it"; the hook fails open).
  The hook runs nothing when its payload names a rejected path. It prints
  `Running: <script>` and the file list on stderr and never writes the ledger.
  `fast --hook` is a handler for a PostToolUse hook that users add to their own
  settings: it reads the hook JSON from stdin, checks the edited file, stays
  silent unless the check fails, and then exits 2 with the output on stderr.
- `verify` reuses the latest passing record of the same command on unchanged
  code instead of running it again. `--force` runs it anyway. Only records this
  machine signed count: every `verify` record carries `local`, an HMAC over its
  fields and the exact command, keyed by a random key at
  `$GODPOWERS_HOME/local.key` (default `~/.godpowers/local.key`). A forged or
  copied ledger, a command whose secret redacts like another's, a ledger with
  an integrity error, or an unreadable key all mean the check runs.
- Review records store the HEAD commit and the findings the author chose not to
  fix (`record review --dismiss "<finding>: <reason>"`). `godpowers reviews`
  lists the rounds since the last pass, and after three failed rounds `reviews`,
  `status`, and `record review --fail` say to stop and rethink.
- `godpowers stats` reports check runs, median recovery time from a failing to
  a passing run, waivers, and review rounds from the ledger.
- `godpowers tests` flags deleted test files, test files that turned binary,
  fewer tests or assertions, and added skip or focus markers since the base (default: the latest `v*` tag). A
  line marked `godpowers: allow-test-change` is a deliberate change.
- `godpowers risk` classifies the change since the base as low, normal, or high
  from its paths. STATE.md `risk:` adds high-risk globs.
- STATE.md `docs:` (globs, or `none`) narrows what counts as documentation for
  the stop gate's allowance (a session that changed only documentation may stop
  without a check) and the low risk tier. It can never widen the built-in rule:
  a path is documentation only if the built-in rule says so, it is not an agent
  instruction file or a high-risk path, and a listed glob matches. A `docs:` or
  `risk:` glob that is wildcard-only, longer than 512 characters, or over the
  alternatives cap is a `lint` error, and a STATE.md with errors (also a
  duplicate key), at the base or in the working tree, gives no documentation
  allowance and a high tier. An unusable `risk:` glob keeps the risk tier high
  (`unusable risk pattern: <glob>`).
- The ship gate warns when `docs:` or `risk:` differs from the base commit's.
- Prose notes flag plan slices that have no `(behavior)` or `(refactor)` kind.

### Changed

- **Behavior change:** `gate ship` fails outside a git work tree with
  `not a git repository: evidence cannot be bound to the code`. Before, it
  passed on the latest records with a warning. The stop gate still fails open
  there.
- `verify` reuses a record only if the gates would accept it too: a locally
  signed record without the exact-command `cmd` identity (from an earlier build
  of this branch) is no longer reused.
- Every record still matches the exact code, as in 7.0: a documentation edit
  voids a review, so record it again after the last change.
- The ship gate scales with risk: it no longer requires a security record for
  normal-risk changes, or a review for low-risk ones. With no base to compare,
  the tier is high and the 7.0 rule applies. `gate ship` takes `--base` and
  warns about `tests` findings.
- File names with a newline or other control character are fingerprinted and
  listed like any other, and a changed one makes the change high risk.
  `changedSince` and `diffSince` fail in a repository without a work tree, and a
  change that cannot be listed is high risk. Compose files named `*.yaml` are
  high risk. The base tag must look like `v<digit>...` and not point at HEAD.
- Gates match a verify record to the declared command by `cmd`, the identity
  of the exact command (a SHA-256, or an HMAC with the machine-local key when
  the command has secret shapes), not by redacted text, so changing a secret
  value in `verify:` no longer reuses the old pass. **A verify record made by
  7.0 has no `cmd`, so it no longer satisfies the stop gate, the ship gate, or
  `status` after you upgrade: run `verify` once.** There is no fallback to
  redacted text.
- A path counts as documentation for the stop gate and the low and normal ship
  tiers only when the rule at HEAD (stop gate) or at the base commit (ship
  gate) and the working rule agree, and a `risk:` glob at the base still
  applies. Editing `docs:` or `risk:` after the baseline cannot loosen a gate.
  A baseline STATE.md that exists but cannot be read counts nothing as
  documentation (stop gate) and makes the tier high (`risk`, ship gate).
- A malformed `local` or `cmd` value makes a record not reusable instead of
  crashing `verify`, and `reviews`, `status`, `stats`, and the reuse message
  print any ledger value as text without throwing.
- Redaction also masks `Authorization: Basic` credentials, Google API keys, and
  quoted secret values in full. Ledger text printed by `reviews`, `status`,
  `stats`, and the reuse message loses control characters, and `reviews`
  tolerates odd `head` and `dismissed` values.
- Plan slices carry a kind: `- [ ] 1. (behavior) <slice>: <how it is verified>`.
  The skills keep refactors apart from behavior changes.
- `/god-review` scopes re-reviews to the change since the last reviewed commit,
  passes dismissed findings and test-guard findings to the reviewer, and
  prefers a reviewer from a different model family. The shared skill names no
  specific model.
- CI cancels superseded pull request runs, lints once, and runs the release
  check in parallel with the test matrix.

## [7.0.1] - 2026-10-08

The first 7.x release on npm: 7.0.0 was tagged but never published.

### Security

- Registering hooks no longer writes `settings.json` or `hooks.json` through
  the predictable temp name `<file>.godpowers-tmp`. A repository that planted a
  symlink at that name could make a `--local` install overwrite the file it
  pointed at, such as a shell startup file. The temp file now has a random name
  and is created exclusively.

### Fixed

- `godpowers doctor` and `godpowers budget` no longer fail with `ENOENT` when
  run from the installed copy (`~/.claude/godpowers` or `~/.codex/godpowers`).
  The installer now copies the skill and agent sources there too.
- Reinstalling from the installed copy no longer deletes the installed skills
  or the copy itself, whatever spelling of its path is used. The new copy is
  built beside the old one and swapped in, the old one goes back if the swap
  fails, and a source without skills or agents fails before anything is
  removed. Staging folders left by a killed install are swept by the next
  install or uninstall.

## [7.0.0] - 2026-09-26

Godpowers is now a small core: 8 commands, 4 agents, and about 4K tokens of
instructions, down from 124 commands, 41 agents, and 1.35 MB of prompt files.
Frontier models plan and review well on their own, so the prompt methodology
was costing tokens without changing outcomes. What remains is what a model
cannot do for itself: durable state, recorded checks bound to exact code, an
independent reviewer, and gates enforced by hooks.

### Breaking changes

- Commands: 124 became 8. Old commands map to new ones as follows.
  - `/god`, `/god-mode`, `/god-next`, `/god-help`, `/god-locate`, and
    `/god-progress` became `/god`. Pass a goal to drive it through the stages
    it needs.
  - `/god-init`, `/god-migrate`, `/god-context`, and `/god-doctor` became
    `/god-init` plus `godpowers doctor` and `godpowers migrate`.
  - `/god-prd`, `/god-arch`, `/god-roadmap`, `/god-stack`, `/god-explore`,
    `/god-discuss`, `/god-story`, `/god-chart`, and `/god-plan` became
    `/god-plan`.
  - `/god-build`, `/god-feature`, `/god-fix`, `/god-hotfix`, `/god-refactor`,
    `/god-debug`, and `/god-repo` became `/god-build`.
  - `/god-review`, `/god-review-changes`, `/god-audit`, `/god-preflight`, and
    `/god-reconcile` became `/god-review`.
  - `/god-harden` and the security half of `/god-update-deps` became
    `/god-harden`.
  - `/god-ship`, `/god-deploy`, `/god-observe`, and `/god-launch` became
    `/god-ship`.
  - `/god-status` stays `/god-status`.
  - Every other command is gone. Use the host directly, or pin
    `npx godpowers@6` if you depend on one.
- Agents: 41 became 4 optional agents (`god-planner`, `god-executor`,
  `god-reviewer`, `god-security-auditor`). `god-spec-reviewer` and
  `god-quality-reviewer` merged into `god-reviewer`; `god-harden-auditor`
  became `god-security-auditor`. No skill requires them: skills describe what a
  step needs, and the agent using the skill chooses the subagent, if any, and
  how to run it, and names and passes its model and reasoning effort
  explicitly before starting it, sized to the subtask rather than inherited
  from the session.
- Project layout: `.godpowers/` now holds `STATE.md`, `PLAN.md`,
  `DECISIONS.md`, and `evidence.jsonl`. Run `godpowers migrate` on a 6.x
  project. It archives the old files under `.godpowers/archive/v6/`, maps the
  old tier statuses to a stage, and deletes nothing.
- Artifacts no longer need DECISION, HYPOTHESIS, or OPEN QUESTION labels on
  every sentence, and the substitution test is no longer a gate.
- Removed: the `@godpowers/mcp` package, the extension packs, install profiles,
  routing and recipes, workflow YAML, the dashboard, automations, suite (multi
  repo) mode, the learning loop, cost tracking, Pillars integration, and the
  6.x CLI operations that served them.
- The package entry point is now `bin/godpowers.js`.

### Added

- Proportional stages: `/god` gives a feature a build and an independent
  review, writes a plan only when the request does not already list its
  requirements, adds a security pass only when the change touches a trust
  boundary, and ships only when you ask. The project check is recorded once
  per build rather than after every slice. In the first A/B run
  (`docs/ab-eval.md`), running every stage matched plain Codex on correctness
  at about 4x the cost; the current flow cost about 2x to 2.8x, with blind
  review scores of 8 and 8.
- Reviews check tests: the review brief and the `god-reviewer` agent ask
  whether each requirement has a test, including the cases that must not
  trigger it.
- Hooks that code enforces, registered by the installer in
  `~/.claude/settings.json` (Claude Code) and `~/.codex/hooks.json` (Codex)
  without touching other tools' hooks:
  - SessionStart prints a three-line project brief and records the session's
    starting code state.
  - Stop asks the agent to verify before finishing when code changed without a
    passing check. It nudges once per code state and passes documentation-only
    changes.
  - PreToolUse blocks `git commit` while `godpowers lint` reports errors.
- Content fingerprints: evidence is bound to a fingerprint of the working
  copy built from git blob hashes with read-only git commands, so it survives
  commits, goes stale on any edit, and works inside Codex's read-only-`.git`
  sandbox.
- `godpowers verify --waive`, `godpowers record`, `godpowers gate ship`,
  `godpowers lint`, `godpowers migrate`, `godpowers clean`, `godpowers doctor`,
  and `godpowers budget`.
- A prompt budget enforced by the test suite: the shared skill stays under
  1,500 tokens, each command and agent under 800, all skills and agents under
  8,000, and the per-session load under 1,200.
- A Claude Code plugin manifest and marketplace entry.
- `scripts/ab-eval.js`, an A/B harness that runs the same tasks with and
  without Godpowers and compares tokens, cost, time, verify results, and diff
  size.

### Security and robustness

- Only the check command declared in STATE.md satisfies the gates, and a record
  covers the code as it was when the check started.
- The fingerprint is read-only and uses `git hash-object`, so it matches git
  for line-ending conversion, LFS, and SHA-256 repositories, and works in
  sandboxes that keep `.git` read-only.
- Hook input is read directly from file descriptor 0, so large or late
  payloads are never read as empty.
- `verify` forwards signals to the check's process group, stops waiting
  shortly after the command exits, and redacts more secret shapes (Stripe keys,
  JWTs, private keys, credentials in URLs) before cutting the output tail.
- The installer writes settings through symlinks and keeps file permissions,
  validates before changing anything, and never removes a user's own hook.
- `clean` and `migrate` skip symlinked instruction files, never remove text
  after an unterminated marker, and only remove the exact Pillars block 6.x
  generated. `migrate` archives every instruction file it changes.
- `init` never overwrites an existing decision log or ledger, and adds a union
  merge rule for the ledger to `.gitattributes`. Projects that keep
  `.godpowers/` out of git get neither that rule nor the AGENTS.md note.

### Fixed

- Claude Code installs now write `<name>/SKILL.md` skill directories, so the
  commands appear in the picker. Thanks to @ikkeflikkeri (#90).
- Reinstalling removes every 6.x leftover: flat skill files, retired agents,
  data directories, version files, and old hook scripts.
- Codex skills install to `~/.agents/skills`, the location current Codex reads.
  Codex agents install as TOML only.

### Upgrade

1. `npx godpowers@7 --claude --codex --global` (or your hosts). This removes
   the 6.x files.
2. In each project, run `npx godpowers@7 migrate --dry-run`, then
   `npx godpowers@7 migrate`. It also removes the old instruction blocks from
   AGENTS.md, CLAUDE.md, and editor rule files.
3. In Codex, open `/hooks` once to trust the new hooks.

## Before 7.0

Releases 0.1.0 (2026-05-09) through 6.4.0 (2026-09-07) built the 6.x line,
which grew to 124 commands and 41 agents. Godpowers 7.0.0 replaced it with 8
commands, 4 agents, and enforcement in code; see 7.0.0 above and
[docs/migrating-from-6.md](docs/migrating-from-6.md). Every earlier release is
tagged (`v0.1.0` through `v6.4.0`) at
https://github.com/hannsxpeter/godpowers/tags, and the full per-release notes
remain in git history: `git show v7.2.0:CHANGELOG.md`.
