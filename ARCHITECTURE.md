# Architecture

Godpowers 7 is a small Node.js CLI with no production dependencies, plus
eight commands, a shared skill and four roles. The instructions tell the model what to do.
The CLI and the hooks check that it was done.

## Principles

1. **The model plans and orchestrates.** Godpowers does not script the model's
   reasoning. Skills name the outcome, the files to keep current, and the checks
   to run.
2. **Code over prose.** Anything checkable is checked by the CLI: evidence
   freshness, file structure, append-only decisions, the ship gate, weakened
   tests, and the risk of a change.
3. **Small always-on footprint.** The test suite enforces a prompt budget
   (`lib/budget.js`).
4. **Use what the host provides.** Subagents, memory, planning, scheduling, and
   usage tracking belong to Claude Code and Codex, so Godpowers does not
   reimplement them. Skills name a default specialist. The lead checks host
   presets and can give the same brief to a compliant alternative in a fresh
   session. The lead names and passes each subagent's model and
   effort explicitly, sized to the subtask, instead of letting it inherit the
   session's.
5. **Process only where it pays.** `/god` gives a feature a build and an
   independent review, writes a plan only when the request does not already
   list its requirements, adds a security pass at high risk or on request,
   ships only when the user asks, and records the project check
   once per build. In the first A/B run
   (`docs/ab-eval.md`), running every stage matched plain Codex on correctness
   at about 4x the cost.

## Layout

```text
bin/godpowers.js      entry point; calls lib/cli.js
lib/                  the CLI (see below)
skills/<name>/SKILL.md  8 commands plus the shared `godpowers` skill
agents/<name>.md      4 optional subagents
hooks/hooks.json      hook registration for the Claude Code plugin
.claude-plugin/       plugin and marketplace manifests
scripts/              test runner, text lint, package and Windows checks, evaluations
test/                 node:test suites
```

Keep `docs/assets/hero.svg` and `docs/assets/quest-map.svg` on `main`.
The published READMEs for 7.3.0 through 7.4.2 load both files directly
from this branch.

## Modules

| Module | Responsibility |
| --- | --- |
| `cli.js` | Argument parsing and dispatch for every command |
| `paths.js` | Project root discovery and the 6.x or 7.x layout check |
| `frontmatter.js` | Flat YAML frontmatter parse and write |
| `templates.js` | Starting content for STATE.md, PLAN.md, DECISIONS.md |
| `json-keys.js` | Reject duplicate keys in structured project data |
| `handoff.js`, `council.js` | Validate active work, assignments, prerequisite IDs, dispositions and round completion |
| `inspection.js` | Explain evidence and outstanding requests using the same eligibility and completion rules as the ship gate |
| `coverage-links.js` | Parse bounded PLAN.md links and match requirement tokens to checks and independent reviews |
| `project-memory.js`, `impact.js` | Reconcile sourced decisions and trace proposed and changed paths to requirements |
| `workflow.md` | Installed reference loaded only by `help --workflow` |
| `state.js` | STATE.md sections, risk lines, validation, field updates |
| `match.js` | Glob matching (case-insensitive, linear time, no regular expressions; a `**` inside a name expands to at most 64 alternatives), `usable` (is a glob wildcard-only, too long, or over the alternatives cap), and comma-separated list parsing for STATE.md settings |
| `policy.js` | Shared constants and checks: the high-risk patterns, control characters in paths and printed text |
| `docs.js` | What counts as documentation (for the stop gate's allowance and the low tier only): the built-in rule, which the `docs:` setting can only narrow, and STATE.md as committed at a baseline |
| `git.js` | Read-only snapshots and the tree fingerprint, changed paths, release base, diffs, lines removed since HEAD, and `readAt` (a file at a commit: absent is null, unreadable throws) |
| `evidence.js` | The evidence ledger: run and record checks, reuse, waivers, attestations, chain |
| `fast.js` | Matches the caller's `--expect` template before file selection, then replaces each `{files}` (only a standalone word outside quotes, judged by a small POSIX quote scanner; anything else is refused) with `"$@"` and runs `/bin/sh -c <script> godpowers-fast <file>...`, so file names are arguments and never shell source (a command with `{files}` is refused on Windows); skips files that resolve outside the project, and runs without writing the ledger; `fast --hook` reads a PostToolUse payload, checks the edited file, and exits 2 with the output on failure |
| `reviews.js` | Review rounds, growth and retry warnings, and recurring corrections |
| `verdict.js` | The pasteable verdict block from the ledger and git; judges like the ship gate, claims no pass on a damaged ledger, exits 0 whatever the evidence says |
| `drift.js` | Base drift: whether the target branch changed files this change also touches, from local refs only (never fetches) |
| `stats.js` | Numbers computed from the ledger |
| `testguard.js` | Flags deleted tests, fewer tests or assertions, and added skip markers since a base |
| `risk.js` | Classifies the change since a base as low, normal, or high, from its paths |
| `gate.js` | Stop gate and the tiered ship gate |
| `lint.js` | Structural checks on `.godpowers/` files |
| `prose.js` | Advisory prose notes for PLAN.md and DECISIONS.md |
| `status.js` | Status, session brief and opt-in handoff including evidence, a HEAD comparison and an advisory outcome |
| `hooks.js` | SessionStart, UserPromptSubmit, Stop, and PreToolUse handlers for Claude Code, Codex and Grok Build |
| `private-temp.js` | Validate ownership, permissions and file types for hook storage |
| `turn.js` | Local Git reads and per-session change detection for the prompt hook |
| `context.js` | The AGENTS.md note and removal of 6.x instruction blocks |
| `init.js` | Project setup and check-command detection |
| `migrate.js` | 6.x to 7.x migration |
| `runtimes.js` | Supported hosts and their directories |
| `install.js` | Install, uninstall, hook registration, 6.x cleanup |
| `doctor.js` | Read-only installation diagnostics |
| `budget.js` | Prompt size measurement and limits |

## Evidence and the fingerprint

`git.snapshot` lists the project's files with read-only git commands:
`ls-files --stage` for tracked files, `diff-files` for the ones that changed on
disk, and `ls-files --others --exclude-standard` for untracked ones. Unchanged
tracked files reuse the blob hash from the index. Changed and untracked files
are hashed by `git hash-object --stdin-paths` without `-w`. A temporary Git
directory isolates working-tree reads from configured helper commands.
Godpowers reuses the real index and objects, Git's built-in conversions and
the repository's hash algorithm. External filters, including Git LFS, do
not run. Staging a transformed file can invalidate a previous check.
Symlinks hash their target text. A clean submodule is identified by its
commit, and a dirty submodule or nested repository is fingerprinted
recursively. If Git cannot hash a file, Godpowers falls back to a Node
hash, then to a size-and-time marker. The
fingerprint is a SHA-256 over the sorted path and hash pairs, leaving out
`.godpowers/`. Godpowers removes private scratch metadata after each read.

`evidence.verify` fingerprints before and after running the command and binds
the record to the code as it was before. If files changed during the run, the
record says so and the check must run again. Each record carries `fp` (the
fingerprint algorithm version), `prev` (the digest of the record before it),
and `digest` (a SHA-256 over its own canonical JSON). `readAll` reports digest
mismatches and invalid lines as errors, and chain breaks (from merges) as
warnings.

For a review or security audit, the caller captures `fingerprint` before
the reviewer starts. A new pass must supply that exact value with
`--expect-tree`. The ledger writer compares it with the worktree before
taking the append lock and stores the supplied value. A later edit can make the
record stale but cannot attach that pass to the edit. The lock serializes
ledger writers. It cannot freeze the filesystem during a review.

Readers validate tracked rounds and their references to earlier checks
and reviews in the same ledger. Broken references are integrity errors.
The 16 MiB ledger limit counts bytes as stored. Council and deep rounds
store en and em dashes as JSON escapes. The 64 KiB limit for each round
counts the JSON encoding of the decoded round. Writers wait up to one
30-second lease. A tracked submission rechecks its
prerequisites under the lock and verifies ownership before replacing the
ledger by renaming a temporary file. Writers refuse to start the final
write in the last second of the lease. Before rename the writer also
checks the original ledger identity, size and timestamps. A private
staging directory ignores its contents in Git, even after interruption.
Failed audit rounds retain structured outcomes with narrative withheld. This local advisory lock cannot
protect against a process suspended between its last check and the write.

Every record matches the exact `tree`. Editing any file included in that
fingerprint, including documentation, makes the record stale. Edits inside
`.godpowers/` leave the fingerprint unchanged. A legacy `code` field is
ignored. Attestations carry `head` (the HEAD commit, or null
outside git). A review record may also carry `dismissed`: up to 20 findings of
300 characters each, redacted, that the author chose not to fix. Review and
harden passes carry `roleVersion: 1` and a `reviewer` identity. A review also
records a nonempty `builders` array of distinct identities. The CLI checks
the reported provider, model and effort on write and again in `statusFor`.
It cannot observe sessions, so the lead checks in the host that the reviewer
or auditor built none of the change.
An older or malformed pass cannot satisfy a gate or revive an earlier pass.
The reports stay readable as history. A
review record carries `diff` (`{ base, files, added, removed }` against the
base, or null without one), which `reviews` uses for the growth warning. The
fingerprint version stays 1. File names with a newline or other
control character are fingerprinted like any other (hashed one at a time,
since `--stdin-paths` reads one name per line).

`docs.js` decides what counts as documentation, and only for two things: the
stop gate's allowance (a session that changed only documentation may stop
without a check) and the low risk tier. Paths that match a high-risk pattern,
have a control character in their name, or are agent instruction files
(`AGENTS.md`, `CLAUDE.md`, `SKILL.md`, and files under `.claude`, `.agents`,
`agents`, `skills`, `prompts`, and similar) are never documentation. A path
counts as documentation only when both the rule committed at the baseline (HEAD
for the stop gate, the base commit for the ship gate) and the working rule say
so, so editing `docs:` or `risk:` after the baseline cannot loosen them; a
`risk:` glob present at the base also keeps matching after the working one
drops it. `docs:` can only narrow: the built-in rule (`byDefaultRule`, which
excludes instruction files) and the high-risk check always apply, and the globs
are one more condition, so no setting a repository controls widens a gate. A
STATE.md that does not exist at the baseline means the built-in rule; one that
exists but cannot be read makes `docs.stateAt` throw, and a STATE.md (baseline
or working) with `state.validate` errors, a duplicate key included, is strict
too: `docs.forStop` returns a predicate that accepts nothing, and `classify`
returns high naming which STATE.md has errors. `match.usable(glob)` is false
for a glob that is wildcard-only, longer than 512 characters, or over 64
alternatives. An unusable `risk:` glob keeps `classify` at high
(`unusable risk pattern: <glob>`) and makes the documentation rule count
nothing. `state.validate` reports unusable `docs:` and `risk:` globs as errors.

`statusFor` takes, for one fingerprint, the last `verify` of the project's
declared check (or any `verify` when none is declared) or `waive` as the check
status, and the last `review`, `harden`, and `ship` records as those statuses. `last` holds those three records themselves.
A verify record also has to be of the declared command itself: it carries
`cmd`, the identity of the exact command, because the stored `command` is
redacted and two commands that differ only in a secret share it. `cmd` is
`sha256:<hex>` of the command when it has no secret shapes (any machine
computes it), `hmac:<hex>` keyed by the machine-local key when it has some, or
null when there is no key. `statusFor`, the stop gate, the ship gate, and
`status` compare identities only. A verify record without a well-formed `cmd`
(every 7.0 record, and one with a null or malformed value) never counts, with
or without a declared command, and there is no fallback to redacted text; after
upgrading from 7.0, one `verify` makes the gates pass again. `stats` still
groups by text.

A failed `verify` record also carries `failedTests`: up to 20 distinct names
of at most 200 characters, taken from TAP or Node spec failure lines as output
streams. Control, format and separator characters are removed, secret shapes
are masked, and the project path is removed where a path starts. Lines over
1,024 characters are not recorded, and an overlong spec line is not counted.
`moreFailedTests` marks a list that may be incomplete. Both are absent when
the check passed or no name was recorded. No gate reads them.

`verify` reuses work, but only a record this machine can vouch for. Every new
`verify` record carries `local`, an HMAC-SHA256 over its fields (all but
`digest` and `local`) and the exact, unredacted command, keyed by 32 random
bytes at `$GODPOWERS_HOME/local.key` (default `~/.godpowers`; directory 0700,
file 0600, created exclusively). The key is not in the repository, the ledger,
or any output. `findReusable` returns the latest `verify` record of the same
redacted command on the current tree only when `readAll` reports no integrity
error anywhere in the ledger, the record passed, has the current fingerprint
version, has neither `changedDuringRun` nor `timedOut`, and its `local`
verifies with this machine's key over the exact current command. That closes
three gaps: two commands whose secrets redact alike, a forged but validly
chained ledger committed to a repository, and a damaged ledger. If the key
cannot be created or read (no home, read-only home, a file others can read),
reuse is off and the check runs; `verify` never fails because of the key.
Signatures and identities that are not 64 lowercase hex digits are never
equal, and never reach the constant-time compare.
The CLI prints the reuse and exits 0 without running the command or appending,
and says that inputs outside git are not covered. `--force` skips the lookup.

## Gates and risk

The ship gate takes a base: the `--base` ref, otherwise the latest `v<digit>`
tag reachable from HEAD that does not point at HEAD itself (so a just-tagged
release is compared with the previous one, and a tag such as `vnext` is not a
release), otherwise none. `risk.classify` lists the paths that differ
from the base (untracked files included); when they cannot be listed (a
repository without a work tree, or a failing git call) the tier is high. A path
with a control character in its name, one that matches a built-in
pattern in `HIGH_RISK_PATTERNS` (in `policy.js`) or a `risk:` glob makes the change high, and so does a `risk:` glob that is unusable or a base STATE.md that cannot be read; only
documentation and test files, or no change, make it low; anything else is
normal. With no base the tier is high, so the gate relaxes only when the CLI can
see what changed. The gate requires a passing check for every tier, a review at
normal and high, and a security record at high, and always blocks on an open
critical risk. A Handoff can require review or audit at any tier.
Completion matches the saved base, fingerprint, builders, requested mode
and prerequisite record IDs. A pending or conflicting round blocks the
gate, even with an ordinary pass. A failed tracked audit requires a fresh
check and review before the next audit. Status and verdict use the same
completion rules. The gate marks optional checks as OK and explains why
they are optional. When a base exists it also runs `testguard` and shows its findings as a warning that
does not block, and warns when the `docs:` or `risk:` setting in STATE.md
differs from the base commit's (a missing file there means no setting, an unreadable one is reported). Outside a git work tree the ship gate fails (`git` check, error): there is no fingerprint to bind a record to, so no record counts. The stop gate still allows the stop there, because hooks fail open.
`drift.js` adds one more warning: the
target branch (`--onto`, else `origin/HEAD`, else `main`) is compared by
merge base with HEAD, and files both sides changed are listed. It uses local
refs only, so it is as fresh as the last fetch, and an unknown answer is
reported as a reason, never an error.

Review rounds are bounded: `reviews` counts failed review records since the
last passing one and says to stop and rethink the approach at three. A
re-review is scoped to the change since the last reviewed `head`, and
dismissed findings are passed on so they are not raised again.
Reviewers can also record corrections. The opt-in report groups the same
scope and observation across different review IDs. Corrections carry no
authority and never affect the gates.

The handoff outcome is advisory. Saved constraints can explain a stop.
Positive outcomes require a current declared check and a clean comparison
with HEAD. At `done` and `ship`, handoff checks for missing passes against
the explicit base or release tag. Both handoff and the independent ship
gate treat a missing base as high risk.

The command (for `fast`, the `/bin/sh -c` script with its argument list) runs in its own process group. A timeout, or a signal to the CLI,
ends the whole group; on Windows the tree is ended with `taskkill`. The CLI
stops waiting shortly after the command exits, even if a background process it
started still holds the output pipes.

## Hooks

The installer registers four command hooks in Claude Code's `settings.json`
and Codex's `hooks.json`. PreToolUse matches Bash. The handler checks for
Git commands because Grok Build skips hooks with a Claude-specific `if`
condition. It accepts both `tool_name` and Grok Build's `toolName` on stdin.

- **SessionStart** takes one snapshot for the brief and the initial
  baseline. It preserves an existing baseline on resume. Session files
  have per-user storage and hashed IDs. The brief treats the saved
  Next as context and warns if the last commit left an older note in place.
- **UserPromptSubmit** compares a separate, small record of [project
  changes](docs/reference.md#changes-between-turns) with the previous
  observation. It sends a short advisory to the agent only on change.
  Small state files use field hashes so an updated date alone stays
  quiet. Fixed guidance identifies meaningful changes without copying
  project text into the prompt.
  It never advances the Stop baseline or reads the conversation history.
- **Stop** compares the current snapshot with the session's starting one (or
  HEAD). It allows the stop when nothing changed, only documentation changed, or
  a passing or waived record matches the current tree. Otherwise it continues
  the turn with instructions: `additionalContext` on Claude Code, and
  `decision: block` on Codex. It nudges once per tree, then lets the turn end
  with a warning shown to the user.
- **PreToolUse** checks direct Git commits and simple commit aliases.
  Stop checks for lint errors after HEAD moves, even when a wrapper hides
  the original command. One reminder covers each affected revision and tree.

In tests, Grok Build 2.0.15 discarded startup and prompt context. On systems with
a user ID, the event and session ID supplied by Grok select a separate
private turn marker. Either callback can arrive first. Under a bounded
lock, they save observation hashes, a pending brief flag and changed
field names. The marker stores no prompt, project text or shell command.
The first eligible PreToolUse renders the brief from current state and
returns context without granting permission. A commit denial takes priority.
At `end_turn`, Stop can deliver the workflow stage and fixed reminders
alongside verification feedback. It excludes free-form notes from the
advisory because Grok treats Stop feedback as a new turn. The stage
appears only once. The full brief remains pending for the first eligible
shell call, even if a text-only turn came first.

On macOS and Linux the hook opens the read end of a private named pipe
before publishing the lock directory. The OS closes that descriptor even
when a hook dies unexpectedly. A competing hook probes the write end
without waiting or sending data. Only `ENXIO` proves there is no reader.
Recovery removes just the observed token, so a replacement owner keeps
its lock. A reassigned process ID has no bearing on ownership.

The Grok marker key changed in 7.5.4. The next observation seeds a fresh
marker and leaves any 7.5.3 lock alone. The Stop baseline is separate.
Delivery clears pending context under the same lock. Shutdown
and cancellation leave the marker alone. With the gate off, the shell
hook can still deliver context but Stop cannot extend the turn.

Hook input is read from file descriptor 0 directly. Checking
`process.stdin.isTTY` would switch it to non-blocking mode and make large or
late payloads read as empty.

Installed hooks never run checks declared in the repository. The CLI
requires an explicit `verify` command and compares `fast --expect` with the
exact parsed template before expanding file arguments. The optional local
[per-edit hook](docs/reference.md#per-edit-feedback-hook) uses the same comparison.

Every hook fails open. The prompt hook drops unreadable input silently
to avoid echoing prompt fragments. Other handlers show internal errors
as system messages.

## Install

T3 Code loads skills through the provider running the thread. `--t3`
selects the Claude Code and Codex installers, optionally narrowed to one.
They share the existing provider directories and trust settings.

The CLI checks all selected hosts before writing. With `--local`, it resolves
the project root and refuses to traverse symlinks beneath it. Claude Code
local and plugin hooks pass script paths in an argument vector. Generated
POSIX shell commands escape path metacharacters.

`install.install(host)` checks the destination before copying skills and
agents. Claude Code, Codex, OpenCode, Devin and Antigravity get skill
directories. The other hosts get flat files. Devin and Antigravity roles use
the host's own tool names. Installing either host clears the Godpowers files
in its former folders, unless a link joins one to a folder in use. Only the Codex installer includes each skill's
`agents/openai.yaml`. It omits Claude Code's
`argument-hint` from the active skill and writes agents as TOML. Only the
executor gets `workspace-write`. The three other roles get `read-only`.

OpenCode uses the global XDG config directory or a project `.opencode/`.
It gets native Markdown subagents and no hooks. The installer checks
each destination for conflicts before writing. A content digest in a
frontmatter comment identifies unchanged files for updates and removal.
Migration checks flat files against stock contents for the same path
from 7.0.0 through 7.5.1. A global config or profile root can be a
symlink. Paths inside it and project installs reject linked destinations.

For the two hosts with hooks, the installer copies `bin/`, `lib/`, the original skill and agent sources
(which `doctor` and `budget` read), and `package.json` to `<host>/godpowers/`
with a `.godpowers-runtime` marker and merges the hook entries.
The copy is built in a staging folder beside the old one, the old one
is moved aside, and the new one is renamed in (the old one goes back if that
fails), so a reinstall from the copy itself works and a failed install leaves a
working copy. On Claude Code and Codex the installed skills and agents call that
copy by path instead of `npx`. The installer only touches entries named `god`,
`god-*`, or `godpowers`, hook commands that run `godpowers.js hook`, and
registrations of 6.x hook scripts that no longer exist. It updates settings
through an exclusively created temp file, preserves their permissions, and
refuses invalid JSON or an unexpected `hooks` shape. Global installs resolve
settings symlinks before writing.

## Tests and budgets

`npm test` runs every `test/*.test.js` file with `node --test`. `npm run
coverage` enforces 90% line and 75% branch coverage on `lib/`.
`test/misc.test.js` fails when any skill or agent exceeds its token budget.
`test/package.test.js` checks that skills, agents, the plugin manifests, the
changelog, the README, and the install and rollback examples agree.
