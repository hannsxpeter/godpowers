# Reference

For a short tour, start with the [README](../README.md). See
[handoffs](#handoffs) for the read-only report and
[changes between turns](#changes-between-turns) for automatic reminders.

## Installation

The [quick start](../README.md#install) installs skills, agents and hooks.
Run the same installer again to upgrade an existing 7.x host. A global npm
CLI upgrade alone leaves the host copies unchanged. For older installs,
follow the [6.x migration guide](migrating-from-6.md).

Use `doctor` to compare the CLI version with the copies installed for
Claude Code and Codex. For other hosts, it checks which files are present.
Check the host's own list to confirm it loaded the skills and agents.
The nine skills are the eight commands and one shared skill.
The four hook events are `SessionStart`, `UserPromptSubmit`, `PreToolUse`
and `Stop`. Check trust separately in Codex with `/hooks`. The CLI can
report registration even when a hook still needs approval.

### Grok Build

Install the rules and agents, then install the four hooks that Grok Build
imports from Claude Code. Restart Grok Build in a project you trust.

```bash
npx -y @hxp-tools/godpowers@latest --grok-build --global
npx -y @hxp-tools/godpowers@latest --claude --global
grok inspect
```

`--grok` and `--cursor` select the same rules and agents under `~/.cursor`.
In the inspection output, check folder trust, Claude compatibility and all
four Godpowers hooks. The `PreToolUse` matcher should be `Bash`.

In tests, Grok Build 2.0.15 ignored context returned directly by
`SessionStart` and `UserPromptSubmit`. On macOS and Linux, Godpowers delivers the project
brief and any changes since the last prompt through the first eligible
shell call. The model sees that context after choosing the command.
If no shell call carries it, `Stop` can continue the turn once with the
workflow stage and fixed reminders. It omits the project name, goal and
saved next step from this fallback. The first later shell call still carries
the full project brief.
A denied commit stays blocked. With the gate off, there is no Stop fallback.

If Grok Build stops showing reminders after an interrupted hook, update
the imported hooks with `npx -y @hxp-tools/godpowers@latest --claude --global`
and restart Grok Build. The hooks use a private named pipe to detect
when the previous hook has exited. The first prompt after an upgrade from
7.5.3 or earlier starts a new comparison for that session. The saved
project notes and verification records stay in place.

### OpenCode

Use OpenCode on its own with Node.js 18 or later.

```bash
npx -y @hxp-tools/godpowers@latest --opencode --global
npx -y @hxp-tools/godpowers@latest doctor
```

Look for 9/9 skills and 4/4 agents under OpenCode. Restart OpenCode and
ask it to use the `god-status` skill. Run `opencode debug agents` to check
for `god-executor`, `god-planner`, `god-reviewer` and `god-security-auditor`.

The global profile is `~/.config/opencode` or `$XDG_CONFIG_HOME/opencode`
when the variable points to an absolute path. For one project, run the
installer with `--local` in its root and check with `doctor --local`.
That checks OpenCode in the current directory's `.opencode` folder.

Each profile contains [skills](https://opencode.ai/docs/skills/) in
`skills/<name>/SKILL.md` and [subagents](https://opencode.ai/docs/agents/)
in `agents/<name>.md`. The planner and both reviewers deny edits and ask
before running shell commands. The executor inherits your permissions.
You choose the provider and model. The installer adds no hooks.

To upgrade from 7.0.0 through 7.5.1, rerun the installer. It removes
unchanged stock files from the old flat layout. Check any remaining
flat files for custom instructions you want to keep. If a custom file
occupies a required path, move it aside, reinstall and compare the
two versions before restoring your changes. To remove the installed
files, repeat the install command with `--uninstall`. Edited files stay
in place.

### T3 Code

[T3 Code loads the selected provider's skills](https://t3.codes/docs/composer#commands-and-skills).
On the machine hosting the thread, use one of these commands.

```bash
npx -y @hxp-tools/godpowers@latest --t3 --global
npx -y @hxp-tools/godpowers@latest --t3 --codex --local
npx -y @hxp-tools/godpowers@latest --t3 --claude --local
```

The first installs both providers in your home directory. The others
install one provider in the current project. Claude Code reads
`.claude/skills`, and Codex reads `.agents/skills`. For a nonstandard
provider home, use a project install. Restart the agent session in T3
Code and select `$god-status` from the skill menu. If it is missing, check
the selected environment, provider and [disabled skills](https://t3.codes/docs/tools#skills).

The installer leaves T3 settings alone. A terminal and a T3 thread with
the same provider and scope share the install. `--t3 --uninstall` removes
both provider installs in that scope. Add `--codex` or `--claude` to remove
just one. `doctor` lists global installs under the providers. Hook execution
depends on the provider session and its trust settings.

### Other hosts

The installer registers no hooks for these hosts. Add `--global` or `--local` as above.

| Host | Flags | Global folder | Project folder |
|---|---|---|---|
| [Devin](https://docs.devin.ai/cli/extensibility/skills/overview), formerly Windsurf | `--devin`, `--windsurf` | `$XDG_CONFIG_HOME/devin`, normally `~/.config/devin` (`%APPDATA%\devin` on Windows) | `.devin` |
| [Antigravity](https://antigravity.google/docs/skills) (`agy`), which replaces Gemini CLI | `--antigravity`, `--agy`, `--gemini` | `~/.gemini/config` | `.agent` |

Both get skill directories and native subagents. The read-only roles list
each host's own tool names. In Antigravity they can only read files, because
it documents no search tool other than the shell. Give them the diff and the
paths to read. Installing or uninstalling either host also
removes the Godpowers files that earlier versions put in `.windsurf`,
`.gemini` or `.antigravity` and prints the paths. Other files there stay.
Folders joined by a link to one in use are skipped.

Devin and Antigravity also read `~/.agents/skills`, where the Codex install
puts its skills. Devin reads the Claude Code skills too. With either install
present, the host may list the skills more than once.

`--copilot`, `--augment`, `--trae`, `--cline`, `--kilo`, `--qwen`,
`--codebuddy` and `--pi` install the skills as flat files and the agents.
`--all` installs every host, including Claude Code and Codex with their hooks.

### Install from a tag

To use a specific release before it reaches npm, clone its tag into a
new directory. The example installs the tagged version for both hosts and
checks the result. The installer runs directly from source with Node.js 18
or later.

```bash
git clone --depth 1 --branch v7.9.0 https://github.com/hannsxpeter/godpowers.git godpowers-7.9.0
cd godpowers-7.9.0
node bin/godpowers.js --version
node bin/godpowers.js --claude --codex --global
node bin/godpowers.js doctor
```

For a terminal handoff from another project, use the installed copy.
These examples assume the default global installation paths.
Run one of these commands from that project's directory.

```bash
node "$HOME/.codex/godpowers/bin/godpowers.js" status --handoff
node "$HOME/.claude/godpowers/bin/godpowers.js" status --handoff
```

### Claude Code plugin

Choose one installation method per host to avoid running hooks twice.
The plugin and local Claude Code hooks need version 2.1.139 or later for
[direct execution](https://code.claude.com/docs/en/hooks#exec-form-and-shell-form).
On Windows use a path free of variable expansion characters for shell hooks
(`%`, `!`, `$` and backticks). Spaces and ampersands are supported.
The Claude Code plugin uses namespaced commands such as `/godpowers:god`.
To [update an existing plugin](https://code.claude.com/docs/en/plugins/install#update-plugins-now)
before your next review, open `/plugin`, select Godpowers under Installed
and choose Update.

```text
/plugin marketplace add hannsxpeter/godpowers
/plugin install godpowers@godpowers
```

### Remove a host installation

For a global CLI-based install, run the installed version's uninstaller
before switching to an older release. Use only the line for the host you
want to remove. For plugin installs, use Claude Code's plugin manager.

```bash
node "$HOME/.codex/godpowers/bin/godpowers.js" --codex --global --uninstall
node "$HOME/.claude/godpowers/bin/godpowers.js" --claude --global --uninstall
```

See the [rollback steps](../CONTRIBUTING.md#roll-back-global-installations)
for a downgrade across both hosts.

## Project files

Everything lives in `.godpowers/`, which you commit with your code:

- `STATE.md` is the one state file. Its frontmatter holds `project`, `stage`
  (plan, build, review, harden, ship, done), and `verify` (your check command).
  Optional keys include [`outcome` and `reason`](#handoffs), `fast` (a file-local check; `{files}` is replaced by the
  changed files, passed as arguments, not on Windows), `docs` (comma-separated
  globs that narrow what counts as documentation, or `none`), and `risk` (comma-separated
  globs that make a change high risk). Its body holds Goal, Now, Next, and Risks. A risk is one checkbox line:
  `- [ ] critical: SQL injection in /search (src/api/search.ts:40)`.
- `PLAN.md` holds the goal, requirements with "Done when" checks, non-goals,
  design, and slices. It is skipped when a request already lists its
  requirements; those go under Goal in `STATE.md`.
- `DECISIONS.md` is an append-only decision log. Entries look like
  `## 2026-09-26: Use Postgres`. To change a decision, add a newer entry.
- `evidence.jsonl` is written only by the CLI. Each record is bound to the exact
  code it describes and chained to the previous one by digest.

## Gates

<p align="center">
  <img src="assets/badge-verified.svg" alt="Achievement: Verified. The declared check passed on this exact code." width="240">
  <img src="assets/badge-reviewed.svg" alt="Achievement: Reviewed. A fresh-context review passed on this exact code." width="240">
  <img src="assets/badge-hardened.svg" alt="Achievement: Hardened. Security review passed for this code." width="240">
  <img src="assets/badge-shipped.svg" alt="Achievement: Shipped. The ship gate passed and the release was recorded." width="240">
</p>

Every verification record stores a fingerprint of your working copy, built
from git's content hashes of every file, including untracked files but leaving
out ignored files and `.godpowers/`. It depends only on content, so a check you
ran before committing still counts after the commit, and any later edit makes
it stale. Snapshots keep built-in line-ending conversion and the repository's
hash algorithm. They disable external filters, including Git LFS. If staging
transforms a file, rerun verification on the staged result.

A record covers the code as it was when the check started. If files change
while the check runs, run it again.

Only the check command declared in STATE.md (`verify:`) satisfies the gates.
Other commands are recorded but do not count.

- **Stop hook.** When a session ends a turn after changing code, and no passing
  (or waived) run of the declared check matches the current code, the agent is
  asked to run `godpowers verify "<cmd>"` first. Changes that only touch documentation
  (markdown, reStructuredText, AsciiDoc, LICENSE, and similar files) pass. The
  agent is asked once per code state, so it cannot loop.
- **Commit hook.** Lint errors block direct `git commit` commands and
  simple Git aliases such as `git ci` for `commit`. A shell function,
  wrapper or GUI may hide the command. Stop also checks the project notes
  after HEAD changes and reports errors once per revision and code state.
  This reminder cannot undo an existing commit.
- **Ship gate.** `godpowers gate ship` scales with the risk of the change
  since the latest `v*` tag (or `--base <ref>`). Low risk needs a passing
  check. Normal risk also needs a passing review record. High risk also needs
  a passing security record. A failed security audit on the current code blocks
  shipping at every risk tier. Address the findings and run `/god-harden`
  again. With no tag and no `--base` there is nothing to
  compare, so the tier is high. An open critical risk always blocks, and
  `tests` findings show as a warning, as does base drift: when the branch you
  will merge into (`--onto`, default `origin/HEAD`, else `main`) changed files
  this change also touches. It never fetches. Outside a git work tree the gate
  fails with "not a git repository: evidence cannot be bound to the code",
  because no record can be tied to the code there.

### Risk tiers

`godpowers risk [--base <ref>]` classifies the change since the base. Low means
only documentation and test files changed (or nothing). High means a changed
path matches a built-in pattern or a `risk:` glob from STATE.md. Everything
else is normal. The built-in patterns (`HIGH_RISK_PATTERNS` in
[lib/policy.js](../lib/policy.js)) cover sign-in and authorization code, sessions,
permissions, crypto, secrets and `.env` files, database migrations and SQL
schemas, payments and billing, CI workflows, Docker and Compose files,
Terraform, Kubernetes and Helm, and deploy and infra folders. Matching is
case-insensitive. A path with a control character in its name (a newline, for
example) is high too, and so is a change that cannot be listed, such as in a
repository without a work tree. The base is the latest tag of the form `v<digit>...`
reachable from HEAD, leaving out tags on HEAD itself, so the gate for a
just-tagged release compares with the previous release. The ship gate warns
when `docs:` or `risk:` in STATE.md differs from the base commit's.

### Records match the exact code

Every record (check, waiver, review, security, ship) matches only the exact
tree it was made on, so any edit, a README typo included, makes it stale; record
the review again after the last change. A check record also has to be of the
declared command itself: `verify` stores an identity of the exact command, and
a record without one (written by 7.0, which kept only the redacted text) never
satisfies a gate. After upgrading from 7.0, run `verify` once.

`docs:` in STATE.md decides only what the Stop hook may let through without a
check (a session that changed only documentation) and what keeps a change in
the low risk tier. It can only narrow the built-in rule, never widen it: a path
is documentation only when the built-in rule says so (markdown,
reStructuredText, AsciiDoc, and a few well-known names) and, when `docs:`
lists globs, one of them matches too. `docs: none` turns the allowance off. A
path also has to count under the rule committed at the baseline (HEAD for the
Stop hook, the base commit for risk and the ship gate) and the working rule,
so editing `docs:` after the baseline cannot loosen a gate. A baseline
STATE.md that exists but cannot be read counts nothing as documentation and
makes the tier high, and so does a STATE.md with `lint` errors (a duplicate
key, an unusable glob), at the base or in the working tree: the Stop hook then
allows no documentation edit unchecked and `risk` says which STATE.md has
errors. Agent instruction files
(`AGENTS.md`, `CLAUDE.md`, `SKILL.md`, anything under `.claude`, `agents`,
`skills`, `prompts`, and similar) are never documentation by default, and
neither is any path that matches a high-risk pattern or a `risk:` glob. A
glob is unusable when it is made only of wildcards (`**`, `*.*`), is longer
than 512 characters, or needs more than 64 alternatives (more than six `**`
inside names in all). `lint` reports an unusable `docs:` or `risk:` glob as an
error. An unusable `risk:` glob (in the working STATE.md or at the base) keeps
the tier high with the reason `unusable risk pattern: <glob>`, and makes the
Stop hook count nothing as documentation. In a glob, `**` inside a name (`src/**.js`) can span directories.

To switch the Stop and commit gates off, add `gate: off` to STATE.md's
frontmatter, or set `GODPOWERS_GATE=off` for one session.

`godpowers init` adds `.godpowers/evidence.jsonl merge=union` to
`.gitattributes`, so branches that each recorded checks merge without
conflicts. Merged ledgers show chain-break warnings, which are expected. If you
keep `.godpowers/` out of git, init leaves `.gitattributes` and AGENTS.md
alone.

## CLI

The commands below are shown as `godpowers <cmd>`. The quick-start install does
not put `godpowers` on your PATH, so run them as
`npx -y @hxp-tools/godpowers@7 <cmd>`, or install the binary with
`npm install -g @hxp-tools/godpowers`.

On Claude Code and Codex, the installed skills call the installed copy of the
CLI by path, so the agent runs the same version as the hooks and needs no
network. Elsewhere they use `npx -y @hxp-tools/godpowers@7`. You can run the commands
directly too:

```text
godpowers init [--name "<project>"] [--verify "<cmd>"] [--goal "<text>"] [--no-agents-md]
godpowers migrate [--dry-run]           6.x layout to 7.x; archives, backs up instruction files
godpowers clean [--dry-run]             remove 6.x blocks from AGENTS.md, CLAUDE.md, rule files
godpowers status [--json]               stage, evidence freshness, risks, saved next step
godpowers status --handoff [--base <ref>] [--json]   saved context, branch, local changes and current evidence
godpowers status --handoff --proposed-path <path>   preview impact (repeatable)
godpowers help --workflow               linked evidence and Council protocol
godpowers verify "<cmd>" [--claim "<text>"]   run a check and record it
godpowers verify "<cmd>" --force        run even if it already passed on this code
godpowers verify "<cmd>" --timeout <seconds>   stop a longer check (default: 900)
godpowers fast --expect "<template>" [--timeout <seconds>] [--json] [files...]   run a matching fast check (timeout default: 120)
godpowers fast --hook --expect "<template>"        check an edited file
godpowers verify --waive "<reason>"     record that no automated check covers this code
godpowers fingerprint [--json]          capture the worktree before reviewing
godpowers record review --pass --expect-tree <hash> --builder <identity> --reviewer <identity> --summary "<text>"
godpowers record harden --pass --expect-tree <hash> --reviewer <identity> --summary "<text>"
godpowers record review|harden|ship --fail --summary "<text>"
godpowers record ship --pass --summary "<text>"
godpowers record review ... --dismiss "<finding>: <reason>"   (repeatable)
godpowers record review ... --correction "<scope>: <observation>"   (repeatable)
godpowers record review ... --builder <identity>   repeat for each distinct builder
godpowers record review ... --base <ref>   store the change size for the growth warning
godpowers record review --pass ... --covers <token>   link a requirement (repeatable)
godpowers record review|harden --round-stdin ... --base <commit>   record a Council or tracked round
godpowers reviews [--base <ref>] [--json]   review rounds since the last pass
godpowers reviews --corrections [--json]   repeated observations across reviews
godpowers verdict [--base <ref>] [--json]   check, review, security, open risks, to paste
godpowers stats [--json]                check runs, recovery time, review rounds
godpowers tests [--base <ref>] [--json] flag weakened tests since the base
godpowers risk [--base <ref>] [--json]  low, normal, or high risk since the base
godpowers gate ship [--base <ref>] [--json] [--onto <ref>]   the release gate, by risk tier
godpowers lint [--notes] [--json]       validate .godpowers/ files
godpowers doctor [--json] [--local]     installed hosts and hooks, or project OpenCode files
godpowers budget [--json]               prompt size of the shipped skills and agents
```

Add `--project <path>` to use a project other than the nearest directory with
`.godpowers/`. `godpowers --help` shows the installer's host flags and `--all`.

`verify` requires an explicit command. Read the declared check and any scripts
it invokes first. A bare `verify` exits 2 without running project code.
If Godpowers detects a Git checkout but cannot fingerprint it, even
`verify --force` exits 2 before running the check or recording evidence.
Check Git access and private temporary storage, then retry. Outside Git,
checks can run, but their records cannot satisfy the ship gate.

The command exits non-zero when the check fails and prints only the last
3,000 characters of output. A failed check also lists and records up to 20
failing test names from TAP `not ok` lines and Node's spec reporter, even when
they fell outside that output. Secret shapes are masked. Quote the command (`verify "pytest -k 'not slow'"`) or
put godpowers options first (`verify --claim x pytest -k "not slow"`).
Stopping `verify` stops the check too.

`verify` reuses work. When the latest record of the same command on the same
code passed, it prints that it reused the record and exits 0 without running
the command or writing the ledger. `--force` always runs it (use it when the
environment may have changed: installed dependencies and the environment are
not covered). `--json` output then has `reused: true`. Only a record this
machine signed is reused: each `verify` record carries `local`, an HMAC with a
key in `~/.godpowers/local.key` (`$GODPOWERS_HOME/local.key`), so a ledger from
a clone, or a record for another command whose secret redacts the same, never
stands in for a run. A damaged ledger, or no readable key, turns reuse off.

`fast` compares `--expect` with the parsed `fast:` command from STATE.md before
substituting paths. For example, use `godpowers fast --expect 'eslint {files}'`
with `fast: eslint {files}`. Supply the reviewed value literally. Reading it
from the checkout automatically would approve any change. A missing or
different template stops the check with exit 2. Put `--` before file names.
The command runs on the files you give it, or on
the files changed since HEAD plus untracked files. It never writes the ledger,
so it is feedback, not evidence. With `{files}` in the command and nothing
changed, it runs nothing. Every `{files}` is replaced by `"$@"` and the
command runs as `/bin/sh -c <script> godpowers-fast <file>...`, so file names
are arguments and never part of the shell script. `{files}` must be a word of
its own outside quotes, backticks, and `$(...)` (`eslint --format "stylish"
{files} --fix` is fine). Inside quotes the shell would split or glob the
names, or pass a literal, so `"{files}"`, `'{files}'`, `` `x {files}` ``,
`x{files}`, `{files}x`, `{files}` next to a non-ASCII space, `{files}` after
a `#` comment, and any command with `${` exit 2 with a message naming the
supported form (the hook fails open). Use `{files}` as a plain argument; other
shell positions, such as a redirection target, are not supported. A very long list of changed files can exceed the
operating system's argument limit (`E2BIG`); the command then fails with exit
2, and passing explicit files is the way around it. Names that start with
`-` are passed as `./-name`, names with control characters are skipped with a
note, and so is any file that resolves outside the project through a symlink.
The hook runs nothing when the payload names a path that is rejected. `fast`
prints `Running: <script>` and the file list on stderr first, so you see what
the repository declared. A command without `{files}` runs as written. Windows
has no such interface: a `fast` command with `{files}` exits 2 with "`{files}`
is not supported on Windows; declare a command without it" (the hook fails
open).

### Working with specialists

The lead chooses a host and checks its model, effort and permissions against
local rules before starting each worker. If a preset cannot meet those rules,
use a compliant fresh session with the same brief. Only the executor writes
code. The lead maintains project state, checks the results and records them.

| Skill | Default role | Hand back to the lead |
| --- | --- | --- |
| `/god-plan` | `god-planner` | Requirements, checks, proposed slices and decisions |
| `/god-build` | `god-executor` | One slice, its tests, failures and fixes |
| `/god-review` | `god-reviewer` | Independent findings and verdict on the supplied change |
| `/god-harden` | `god-security-auditor` | Security checks, findings, coverage gaps and verdict |

Use the same base commit for risk, review, handoff, verdict and shipping.
If the paths miss a trust boundary, add a matching `risk:` glob in STATE.md
and check the tier again. Shipping alone does not trigger an audit. High
risk or an explicit audit request does. Send any security fix back to its
builder with a regression test. Verify the changed code, get a new independent
review, then audit it again before marking the task done.

### Linked work

These opt-in features require the CLI and skills from the same checkout.
Run `godpowers help --workflow` for the installed protocol and field names.
Existing projects need no migration. Prose under Links or Handoff remains
ordinary context. A fence signals structured data and must use lowercase
`json` with three backticks. The lead can add a fenced JSON object
under `## Links` in PLAN.md. Keep IDs stable in the Requirements section,
for example `- R1: Preserve quotes. Done when: Embedded quotes round-trip.`
Use a numbered slice such as `- [ ] 1. Escape quoted cells.`

```json
{"R1":{"slices":[1],"files":["export.js"],"tests":["quotes.test.js"],"docs":["README.md"],"decisions":["csv-escaping"]}}
```

Use `godpowers status --handoff --base HEAD --proposed-path export.js --json`
before editing. Repeat the path option as needed. Keep the resolved base
for the whole task. The impact report separates proposed and actual paths.
Direct links name a path. Possible links share a decision. Ambiguous moves,
unlinked files and unavailable comparisons stay visible. Inspection never
runs referenced files. Plan and decision parsing is limited to 128 KiB each.
For an oversized plan or invalid UTF-8, lint warns and skips all plan
checks, including Goal, Slices and placeholders. Coverage has no tokens.
For longer decision logs, lint warns and checks Git's deletion count against
HEAD. It skips headings, prose and structured annotations. Removed lines,
unreadable logs and unverifiable comparisons still fail lint.
Both checks on decision history detect rewritten or deleted lines. They
cannot tell whether added lines went at the end or between earlier entries.

Lint, handoff, verdict, shipping and tracked rounds require a regular ledger
of at most 16 MiB. If it grows too large, preserve an intact backup and
archive completed history. Keep unresolved findings and all active rounds.
Every retained round, including a completed one, needs its referenced
check and any referenced review earlier in the same ledger. Run lint, verify the code again
and repeat required reviews and audits before relying on a new ledger.

Copy each `coverage.requirements[].token` before the run. For a focused
check, use `verify --covers TOKEN --claim "Quoted cells round-trip" "node --test quotes.test.js"`
with this CLI. Repeat `--covers` before the command. Later arguments can
belong to the program being tested. A reused result cannot acquire new
claims or links. Use `--force` to request a new run.

Keep the focused invocation distinct from the declared project check.
For example, if the declared command is `node --test quotes.test.js`, use
`node --test ./quotes.test.js` for the focused check with `--covers`.
Coverage uses the newest run of each exact command on the current tree.
A later run of the same command without `--covers` supersedes its link.

| Column | Meaning |
| --- | --- |
| Implemented | The linked slice boxes are checked. The lead reports this progress. |
| Exercised | A linked successful check has an explicit observation. A claim without a matching test argument is marked manual. |
| Verified | A successful check names a linked, fingerprinted test as a literal argument on the same tree and requirement token. |
| Reviewed | An eligible independent review pass carries the current token through `--covers TOKEN`. A risk exemption is optional. |

Simple literal arguments may use quotes or a leading `./`. Expansions,
pipes, redirects and glob patterns do not establish a test link. A link
records what the caller ran. Inspect the runner and original output to
confirm which assertions actually executed. A passing general suite alone
fills no row. Changing acceptance text or links retires the old token.
These columns are advisory. The declared check and risk gates still apply.

### Review and audit Councils

| Request | Sessions | Extra step |
| --- | --- | --- |
| `/god-review [base]` or `/god-harden` | One | Standard inspection |
| Add `--council` | Three fresh sessions of the existing role | One consolidated verdict |
| Add `--council --deep` | Three fresh sessions of the existing role | One response per participant per disputed finding |

These are skill options. Passing `--deep` alone is invalid. Only a user's
explicit Council request selects that mode for a stage. Review focuses on
correctness, maintainability and test coverage. Audit focuses on access and
privacy, reliability and recovery, and cross-component risks. The designated
participant also owns the full inspection. The lead checks independence
against every builder and gives each session the same frozen evidence.
The host controls isolation. The CLI validates the declarations and cannot
observe the conversations.

Save the work ID, base commit, assignments, all builder identities, open
finding IDs and both requested modes before dispatch. Use the optional
`## Handoff` JSON block in STATE.md described in `help --workflow`.
Confirm the saved base against the intended comparison before resuming.
Use `status --handoff --json --base <resolved-commit>` for owners, modes,
prerequisites and record IDs in `workflow`. Save a fresh round ID,
fingerprint and prerequisite IDs with each request. A tracked round needs
a resolved commit and a passing project check. An audit requiring review
also needs the prior eligible review ID for that check, tree and base.

Use a distinct work ID per independent branch task. A round ID must be
unique within that work, including across stages. Complete focused runs
before dispatch. Rerunning the declared project check creates a new check
ID even on unchanged code and requires fresh tracked rounds. Reusing the
same record leaves its ID intact.

The verdict reports a pending or blocked request even when an earlier
inspection passed. Its `evidenceDetails` field describes the underlying
records. Compare `workflow` with the ship gate to check the requested modes.

Keep first assessments separate. Verify dissent even when two participants
pass. A current critical or high finding needs a correction and a new round
or an evidence-backed dismissal. Preserve omitted findings as unverified.
The designated participant returns a final verdict. The lead adds
`--round-stdin --base <resolved-commit>` to the corresponding record command,
supplying one JSON report of at most 64 KiB. Provide the designated identity
and, on review, all builders even for failures. Only a pass takes
`--expect-tree`. Both results must match the captured fingerprint.

Treat the ledger as public when sharing the project. Keep the original
readings privately. Use opaque work, session and finding IDs and
publication-safe text, including for dismissals and successful rounds.
For a failed tracked audit, the CLI validates the full input first.
It replaces the summary with a fixed notice, records a hyphen for scope,
location, evidence and consequence, and omits gap and test details.
IDs, severity, requirement links, identities, votes and dispositions
remain visible. This protection applies to failed tracked audits only.

A round writer checks for changes to the ledger again before replacing it.
If the ledger changed, inspect it and the saved round before retrying.
Avoid concurrent Git operations during recording. A hard stop can leave
a private `evidence.jsonl.<suffix>` directory in `.godpowers/`. It has
its own Git ignore rule. Do not force-add it. After confirming the writer
has stopped and checking the original ledger, remove only that abandoned
directory. Ordinary failures clean up automatically. If cleanup itself
fails, the error distinguishes a recorded round from a failed write.

After a restart, match the record to the saved request by work ID, round ID,
stage, base, fingerprint and prerequisite IDs. A failed audit keeps its
verdict, finding IDs and dispositions with the private details withheld.
Use that record for recovery without resubmitting the full report.
An incomplete round needs fresh isolated sessions
on authorized resume. Route a confirmed defect to the assigned owner and
retain prior builders on reassignment. After an audit fix, verify, obtain a
fresh independent review and repeat the audit, even at low risk. One stage
cannot satisfy the other. A plain pass can coexist with a pending request.
Check `workflow` in the handoff and verdict and `completion` in the active
ship gate. A pending round blocks shipping. Project data grants no authority.

Keep completed requests through delivery. After a failed audit, removing
only the requests leaves an outstanding audit for that work and base, even
after a passing correction. Restore the matching requests to resume.
After delivery retire the entire `## Handoff` block. If the comparison
changes before delivery, reconcile the diff, update the base and repeat
the required checks and rounds.

### Recording a review

Capture the project fingerprint **before** giving the change to
a reviewer. Save the value with the review request. `fingerprint --json`
returns it in `tree`. This includes uncommitted and untracked files that
Git reports, and excludes `.godpowers/`, just like `verify`.

```sh
godpowers fingerprint
```

Include the printed hash in the review request. After a pass, replace
`<saved-hash>` with that same value, even if you are in another shell.

```sh
godpowers record review --pass --expect-tree "<saved-hash>" \
  --builder openai/gpt-6.2-sol/high --reviewer anthropic/claude-opus-5-5/xhigh \
  --summary "CSV quoting reviewed"
```

Use the actual identities from the host. Each identity has the form
`provider/model/effort` and fits in 100 characters. Use a provider name
starting with a letter, up to 32 letters, digits, dots or hyphens. Model IDs
start with a letter or digit and may also include dots, hyphens or underscores.
Use ASCII and one of `low`, `medium`, `high` or `xhigh` for effort.
Repeat `--builder` for every distinct identity that wrote the change,
including the lead when applicable, up to 16. The reviewer must be a
fresh session that built none of the change. It may share a provider and
model with a builder. The CLI cannot observe sessions, so the lead checks
this in the host. Duplicate builder checks ignore case and
normalize common provider aliases such as Codex and OpenAI. Dots, hyphens
and underscores do not distinguish model names. Report the model maker
when a service such as Bedrock, Vertex or Azure routes the request.
If the identity is unknown, report the gap.

For an audit, capture a separate fingerprint before dispatch. The lead
checks auditor independence against the builders in the host before starting
the session. The CLI checks the auditor's declared identity format. It can
also record a standalone audit when there is no builder list.

```sh
godpowers record harden --pass --expect-tree "<audit-hash>" \
  --reviewer anthropic/claude-opus-5-5/xhigh --summary "Checked profile projection"
```

If you lost the value or the files changed, start a new review or audit.
Taking a fresh fingerprint just to retry would
lose the connection with what the reviewer saw. A commit ID alone cannot
detect an edit in a working file.

Upgrade installed copies and scripts together. Previous review and audit
passes stay visible in history. Get a fresh round to meet the new identity
requirements. Omit `--expect-tree` for failures and ship records. The CLI
checks declarations for consistency. It cannot authenticate a host session
or discover an omitted builder.

`reviews` lists the review rounds since the last eligible pass, with the commit
each saw and the findings dismissed. A pass without valid participant identities
remains in the ledger and historical statistics. It cannot reset the failure
count or contribute a round to the verdict. After three failed rounds it says to stop
and rethink the approach. Record a finding you chose not to fix with
`record review --fail --summary "<text>" --dismiss "<finding>: <reason>"`, so
the next reviewer is not asked about it again.

`reviews` shows the reported reviewer and builders. Failed reviews and
audits can keep a free-form reviewer label. `record review --base <ref>`
also stores the size of the change. `reviews` and `record review` warn when it grew by more than 25%
(and at least 20 lines) during review.

`verdict` prints the check, review rounds, builders, reviewer, security
result, auditor and open risks for the current code. Its JSON output includes
`review.builders`, `review.reviewer` and `security.reviewer`. Paste the
verdict unedited into a PR description or release notes. It judges evidence
like the ship gate, claims no pass while the
ledger has integrity errors, and exits 0 whatever the evidence says (a bad `--base` exits 2).

`stats` reports from the ledger: check runs with passes, failures, and median
and longest duration, the median time from a failing run to the next passing
one, waivers, and review rounds.

`tests` compares the working tree with the base (default: the latest `v*` tag;
exit 2 when there is none and no `--base`) and flags deleted test files, test
files that turned binary, fewer test declarations or assertions in a file, and
added skip or focus markers. It
exits 1 with findings. Put `godpowers: allow-test-change` on a line to mark a
deliberate change.

### Recurring corrections

Use `--correction` on a review record for a confirmed problem. Keep the
scope narrow and the wording consistent. Dismissed findings and free-form
summaries do not count. For example, if the review failed because the
exporter dropped a quote, record the finding in that review.

```sh
godpowers record review --fail --summary "Quoted CSV fields lose data" \
  --correction "csv: Embedded quotes are lost"
godpowers reviews --corrections
```

The read-only report groups the same scope and observation across at
least two distinct review records. Repeating an observation within one
review counts once. Matching is exact and case sensitive after trimming.
Each review accepts up to 20 corrections with a scope of up to 100
characters and an observation of up to 300. Keep secrets out of both
fields. The CLI rejects recognized secret patterns, including a scope
that looks like a credential assignment. Use a scope like `auth` for
password checks. Correction reports and writes require a regular
ledger file of at most 16 MiB and stop on integrity errors. The report
warns and skips unreadable correction details on otherwise intact records.
Confirm that the cases share a cause before adding a regression test. For a lasting
project rule, check prior decisions first, then append an entry like
this to `.godpowers/DECISIONS.md`.

```md
## 2026-12-18: Preserve quotes in report exports
Observation: Embedded quotes are lost
Decision: Round-trip quoted fields through the CSV reader in the exporter test.
Scope: csv
```

The report cannot change project files, grant permissions or relax a gate.
Changes to authority, spending or production access still require approval.

#### Confirming decisions

An explicit topic such as `hooks/cleanup` groups different observations
across reviews. Start an observation with `[contrary]` to flag a counterexample.
Inspect the original observations in `reviews --corrections --json`. Only the
lead can confirm a lesson. Under its own dated DECISIONS.md heading, append
one fenced block like this.

```godpowers-decision
{"id":"csv-escaping","scope":"export/quotes","disposition":"accepted","reason":"Older readers require doubled quotes."}
```

Use `sources` for record ID and digest pairs, `paths` for the impact report's
path-to-hash map and `suggestion` for a candidate ID. A confirmed audit finding
can cite its single audit record without increasing review counts. Rejections
stay quiet only while their sources match. A deferral requires a UTC
`revisit` date. To reopen or supersede, append a new ID with the same scope
and `supersedes` naming the earlier ID. Changed anchors, missing evidence and
conflicting successors prompt inspection. Ordinary prose remains valid.

The handoff and verdict include `evidenceDetails` for each check or stage.
It distinguishes absent, stale, ineligible and unreadable evidence from
current pass, fail and waiver records. A dirty checkout can have an unknown
task outcome and an outstanding review at the same time.

### Handoffs

Run `godpowers status --handoff` to inspect a task before picking it up
in another session.
The report combines the first lines of Goal, Now and Next with the current
branch, HEAD, local changes, evidence and risk counts. The saved next step
can be out of date. Check recent commits and the working files before
acting on it. The command does not run tests or update project state.

Ask `/god-status` to catch up for a recommendation to continue, revise
the approach or retire the task. The skill compares the last request
and any later replies with the files, commits and available PR evidence.
For example, a saved note may say the team is waiting for a CSV format.
If you already chose the format and the exporter now uses it, the agent
can point to a missing regression test instead of asking again.
The skill leaves the checkout, PR and thread alone.

For a v7 project, `--json` separates the saved suggestion in `recordedNext`
from observations about the checkout. Plain `status --json` calls the
same suggestion `next`. Outside a v7 project the handoff returns only the
layout.

The handoff also explains why work stopped. For example, add
these optional fields to the existing frontmatter of `STATE.md` when
the owner needs to make a choice. Remove or update both when it is resolved.

```yaml
outcome: waiting-user
reason: The owner needs to choose the rollout date.
```

`outcome` accepts `ready`, `blocked`, `waiting-user`, `complete` or `unknown`.
A reason requires an outcome. The CLI reports whether the result came
from the notes (`recorded`) or from project evidence (`derived`). A current
failed check or review, the review limit or an open critical risk can
override a positive note. A damaged ledger leaves the evidence unknown.

`ready` means the saved task can be picked up. At stage `done`, the
handoff can report `complete`. Both require a current passing declared
check, an enabled gate, a ledger without integrity errors, unchanged code
relative to HEAD and a matching state file without a stale-note warning.
At stages `done` and `ship`, a missing required review or audit blocks a
positive outcome. Use `status --handoff --base <ref>` for a specific
comparison. The default is the release base. Without a base the tier is high.
A chain break after merging ledgers is advisory. A recorded blocker
or pending decision can still appear while work is uncommitted or
the previous commit is unavailable in a shallow clone.
Always check the latest request. No outcome authorizes a release or
substitutes for `gate ship`.

Session briefs and both status views warn if the working `STATE.md`
matches the file in both HEAD and its first parent. At least one commit
landed without updating the note. Even an unrelated commit can produce
that signal. The comparison skips notes over 64 KiB and unavailable Git
objects. With or without a warning, check the saved step against the task.

If the saved step says to merge a PR, check whether it already landed on
the target branch. If the PR merged but publishing failed, save the failed
run and the remaining action in `STATE.md` when authorized to update the
handoff. A read-only catch-up should report that discrepancy and leave the
notes alone. Each Git worktree has its own copy of the notes.

| Field | Meaning |
| --- | --- |
| `outcome` | Advisory `status`, `reason`, `nextAction` and `source`. The action is separate from the saved `recordedNext`. |
| `git.state`, `git.branch`, `git.head` | The checkout state, branch name and full commit ID. A detached checkout has no branch. A new branch before its first commit has no HEAD commit. |
| `git.changes` | A total and up to 12 sorted display paths whose contents differ from the reported commit, including deletions and untracked files. A null value means the comparison was unavailable. |
| `evidence.current` | The check result and review, security and ship attestations for the current project contents. A waiver is distinct from a pass. |
| `evidence.otherTrees` | Counts of checks, waivers, reviews, security and ship records on other project contents. Waivers count under `check`. The counts include failures. |
| `evidence.ledger` | Ledger error and warning counts. Integrity errors make current evidence unknown. |
| `gate` | The active gate setting, `on` or `off`. |
| `failedReviewRounds`, `warnings` | The number of failed rounds since the last passing review and any warnings. Three failed rounds prompt a reminder to reconsider the approach. |

If the code changed during a passing check and later returned to the
starting contents, the handoff reports the check as unknown. Run
`godpowers verify "<cmd>"` again. A handoff is informational and does not change
the gates.

The path comparison follows the [fingerprint rules](#gates). It excludes
ignored files and `.godpowers/`. It can miss a staged change if the working
file already matches HEAD again. Inspect the index separately before
committing. Display paths can be shortened or escaped. Read the original
paths from Git before using them in a command.

Use the handoff locally. It omits raw check output and review notes, but
state text, branch names and paths can still contain private information.
For a PR, use `godpowers verdict`.

### Changes between turns

The Codex and Claude Code installs register a `UserPromptSubmit` hook.
It observes changes on systems with POSIX ownership checks, including
macOS and Linux. On Windows the command starts and exits silently.
In a v7 project it compares the following local signals with the last
observation for the same checkout and session.

- The branch and HEAD commit, including a branch switch at the same commit.
- The target ref, using the local copy of `origin/HEAD` or local `main`.
  No fetch runs. Remote changes appear only after a fetch updates the ref.
- The contents of `STATE.md`, `PLAN.md` and `DECISIONS.md`. For files over
  64 KiB the hook checks size and timestamps.

For a readable, well-formed state file within that limit, the reminder
names the changed fields. It distinguishes the goal, work in progress,
next step, stage, verification command, risks, gate, outcome and other
settings. It flags changes to open critical risks even if the count
stays the same. Changing only the `updated` date stays quiet. If the hook
can detect a change but cannot identify the field, it reports a state
change. All guidance uses fixed text.

Session start or the first prompt establishes a baseline. The first
successful Git read establishes the ref baseline. When the signals stay
the same, the hook adds no context. A change gives the agent a short
reminder to check the current request before resuming. This includes
changes the agent made itself. The hook does not scan source files, run
checks or contact a provider. Ask for a catch-up to inspect uncommitted
work and available PR information.

The hook stores digests in a private temporary directory. If a reboot or
cleanup removes them, a resumed session starts with a new baseline.
Ask for a catch-up to reconstruct older work. The hook saves no
prompt text, branch names or note contents. A missing session ID, unsafe
storage, a prompt payload over 2 MiB or lack of POSIX ownership checks
disables that observation. The prompt still proceeds. This advisory is
independent of the Stop gate and its original baseline. If a hook is
killed while holding the session lock, advisories can stay silent for
that session until temporary storage is cleared. A new session has its
own lock. An explicit catch-up works independently.

## Per-edit feedback hook

The installer leaves per-edit checks off. To enable one in a trusted project,
put the following hook in its uncommitted `.claude/settings.local.json`.
Replace the template with your reviewed `fast:` value and inspect the scripts
it calls. Keep the hook local to that project. A template can name a script
whose contents differ between checkouts.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$HOME/.claude/godpowers/bin/godpowers.js\" fast --hook --expect 'eslint {files}'",
            "timeout": 30
          }
        ]
      }
    ]
  }
}
```

`fast --hook` reads the hook's JSON from stdin. If `tool_input.file_path` (or
`tool_input.path`) is a file inside the project, it checks that file;
otherwise it checks the files changed since HEAD. It never writes the ledger.

- Exit 0 means the check passed or was skipped. A missing or changed
  template, a rejected path or an internal error produces a warning on
  stderr. Review the change before updating `--expect`.
- Exit 2: the check failed. The output tail and a one-line summary go to stderr,
  which Claude Code shows to the agent, so it can fix the edit.

Keep the `timeout` short (seconds, not minutes); a check that cannot finish
quickly belongs in `verify`, not in a per-edit hook.

## Measure it yourself

The [behavioral suite](behavior-eval.md) compares two versions on seven
tasks. The [A/B harness](ab-eval.md) compares work with and without
Godpowers in separate Git worktrees. It records tokens, cost, time,
verification results and diff size.

## Limits

- Review, security, and ship records are attestations: the CLI records that the
  agent says a review passed, bound to the code it reviewed. Only `verify`
  records are backed by an executed command.
- The evidence chain detects hand edits. It cannot stop someone who rewrites
  the whole file and recomputes every digest.
- Hooks are installed only for Claude Code and Codex. Grok Build imports the
  Claude Code hooks. On other hosts the gates are instructions.
- See [limits of the published results](../README.md#limits) for what the
  comparisons cover.
