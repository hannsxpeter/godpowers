# Security Policy

## Reporting a Vulnerability

Please report vulnerabilities privately so users are not exposed before a fix
ships. **Do not open a public GitHub issue.**

Use GitHub's private vulnerability reporting:
https://github.com/hannsxpeter/godpowers/security/advisories/new

Include what you have. A partial report is far better than none:

- what the vulnerability is,
- how to reproduce it,
- what the impact could be,
- a suggested fix, if you have one.

### What to expect

- Acknowledgment within 7 days, on a best-effort basis
- An assessment within 14 days
- A fix timeline based on severity
- Credit in the CHANGELOG when the fix ships, unless you prefer otherwise

## What Godpowers does on your machine

Knowing this helps you judge the risks.

- **The installer** writes skill and agent files into your AI tool's config
  directory, copies the CLI to `<config>/godpowers/`, and merges four hook
  entries into `~/.claude/settings.json` or `~/.codex/hooks.json`. It only
  changes entries it owns and preserves settings permissions. Global installs
  support symlinked settings. Local install and uninstall refuse to traverse
  links under the project. Use a trusted checkout and keep other processes
  from replacing directories while the installer runs.
- **Hook commands** run `node <config>/godpowers/bin/godpowers.js hook <event>`.
  Local and plugin hooks require [Claude Code 2.1.139 or later](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21139)
  to pass the script path directly as an argument.
  Snapshots disable the Git filesystem monitor and isolate Git reads
  from external clean filters. The hooks make no network requests.
  Internal errors let the turn proceed.
- **Session and gate hooks** run at session start, at the end of a turn
  and before a commit. They read project files and local Git data. The
  session file holds snapshot hashes and reminders and is pruned after a
  week. On POSIX, Godpowers validates ownership, modes and link counts.
  It can fall back from temporary storage to `~/.godpowers-sessions` or
  the macOS user temp directory. Windows uses the account profile and
  its inherited permissions. If all locations fail, the brief warns that
  the baseline could not be saved. Hooks are advisory in this case.
- **The [prompt hook](docs/reference.md#changes-between-turns)** compares
  local Git refs and project notes on systems with POSIX ownership checks.
  It stores digests in a separate private temporary directory and never
  saves prompt text. A failure leaves the prompt unblocked.
- **`verify` and `fast`** run shell commands with your permissions. Inspect
  the project commands in `.godpowers/STATE.md` and the scripts they call
  before running them. Pass the command explicitly to `verify`. Pin a literal
  template for `fast` using `--expect`. The pin covers command text only.
  It cannot protect against changes to referenced scripts or dependencies.
  The four installed hooks never invoke these checks. Enable the optional
  per-edit hook only for a trusted project.
- **The evidence ledger** stores the last 3,000 characters of each check's
  output. A failed check also stores up to 20 failing test names from
  anywhere in the output. Common secret shapes (GitHub, OpenAI, Stripe, Slack, AWS, Google,
  and npm keys and tokens, JWTs, private keys, credentials in URLs, bearer
  headers, and `password=` style values) are masked before writing, but
  masking is not exhaustive. Do not print secrets in test output.
- **Tamper evidence** is not tamper proofing. The digest chain detects hand
  edits to the ledger. Anyone who can rewrite the whole file can recompute it.

## Scope

In scope:

- `bin/` and `lib/` (file system writes, hook handling, command execution,
  settings merges)
- the hook registrations and the plugin manifest
- skill or agent instructions that could lead an agent to leak credentials or
  take destructive actions

Out of scope:

- model behavior (report it to the model provider)
- vulnerabilities in dependencies (report them upstream)
- commands a user or agent chooses to pass to `godpowers verify`

## Supported versions

| Version | Supported |
| --- | --- |
| 7.x (latest release) | Yes |
| 6.x and earlier | No. Upgrade to 7. |

## Disclosure policy

Coordinated disclosure: we acknowledge, fix, agree on timing with the reporter,
and publish after the fix is released. We aim for fix to disclosure within 90
days, faster for critical issues.
