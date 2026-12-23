/**
 * Command-line interface. `bin/godpowers.js` calls `main`.
 */

const fs = require('fs');
const path = require('path');
const tty = require('tty');

const { RUNTIMES, ALIASES, runtimeKeys } = require('./runtimes');
const install = require('./install');
const { findProjectRoot, cliCommand } = require('./paths');
const initTools = require('./init');
const migrateTools = require('./migrate');
const evidence = require('./evidence');
const { hasDuplicateKeys } = require('./json-keys');
const { ROUND_BYTES } = require('./handoff');
const { formatRound } = require('./council');
const gate = require('./gate');
const lint = require('./lint');
const status = require('./status');
const doctorTools = require('./doctor');
const budget = require('./budget');
const hooks = require('./hooks');
const stateStore = require('./state');
const context = require('./context');
const gitTools = require('./git');
const reviewTools = require('./reviews');
const statsTools = require('./stats');
const fastTools = require('./fast');
const testGuard = require('./testguard');
const riskTools = require('./risk');
const verdictTools = require('./verdict');
const { plain, ledgerText } = require('./policy');
const coverageLinks = require('./coverage-links');

const SRC_DIR = path.resolve(__dirname, '..');
const VERSION = require('../package.json').version;
const VALUE_OPTIONS = new Set(['project', 'name', 'goal', 'verify', 'claim', 'timeout', 'summary', 'waive', 'dismiss', 'correction', 'base', 'reviewer', 'builder', 'onto', 'expect', 'expect-tree', 'covers', 'proposed-path']);
// Value options that may repeat; their values collect into an array.
const LIST_OPTIONS = new Set(['dismiss', 'correction', 'builder', 'covers', 'proposed-path']);
// Options `verify` keeps for itself after a quoted command.
const VERIFY_OPTIONS = new Set(['claim', 'timeout', 'waive', 'project', 'json', 'force']);
const NO_BASE = 'No base to compare against: no v* tag is reachable from HEAD. Pass --base <ref>.';
const COMMANDS = ['init', 'status', 'verify', 'fingerprint', 'record', 'gate', 'lint', 'migrate', 'clean', 'doctor', 'budget', 'reviews', 'stats', 'fast', 'tests', 'risk', 'verdict', 'hook', 'help', 'version'];

const HELP = `godpowers ${VERSION}: durable project state, evidence-backed "done", and gates enforced by hooks.

Install (default: Claude Code, global):
  npx @hxp-tools/godpowers --claude --global       also --codex, --opencode, --grok-build (--grok or --cursor),
                                                  --devin (--windsurf), --antigravity (--agy or --gemini), ... or --all
                                                  use --local for this directory
  npx @hxp-tools/godpowers --claude --uninstall
  npx @hxp-tools/godpowers --t3 --global           T3 Code via both providers, or add --codex or --claude for one

Project commands (run inside a repo):
  init [--verify "<cmd>"] [--goal "<text>"] [--no-agents-md]   create .godpowers/
  migrate [--dry-run]                   move a 6.x project to the 7 layout (archives, backs up instruction files)
  clean [--dry-run]                     remove 6.x instruction blocks from AGENTS.md, CLAUDE.md, rule files
  status [--json]                       stage, evidence freshness, open risks, next step
  status --handoff [--base <ref>] [--json]  working changes and evidence for resuming work
    --proposed-path <path>              preview impact (repeatable)
  help --workflow                       linked evidence and Council protocol
  verify "<cmd>" [--claim "<text>"]     run a check and record the result against the current code
  verify [--covers <token>] "<cmd>"   link a requirement (repeat before the command)
  verify "<cmd>" --force                run even if the same check already passed on this code
  verify --waive "<reason>"             record that no automated check covers the current code
  fingerprint [--json]                  print the worktree fingerprint to capture before review or audit
  record <review|harden|ship> --pass|--fail --summary "<text>"
  record review|harden --pass ... --expect-tree <hash>   require the fingerprint captured before review or audit
  record review ... --dismiss "<finding>: <reason>"   (repeatable) note a finding you chose not to fix
  record review ... --correction "<scope>: <observation>"   (repeatable) note a review correction
  record review|harden --pass ... --reviewer <provider/model/effort>   required for a pass
  record review --pass ... --covers <token>   link a requirement (repeatable)
  record review --pass ... --builder <provider/model/effort>          repeat for every builder
                                        The reviewer must be a fresh session that built none of the change. The lead checks this in the host.
                                        Example identity: anthropic/claude-opus-5-5/xhigh
                                        Failed reviews and audits can include an optional --reviewer "<name>".
  record review|harden --round-stdin ... --base <commit>   record the pending Handoff round from bounded JSON
  record review ... --base <ref>        measure the change's size against <ref> (default: latest v* tag)
  reviews [--base <ref>] [--json]       review rounds since the last passing review, who reviewed, change size, and growth
  reviews --corrections [--json]       suggest follow-up for repeated scoped observations across review records
  stats [--json]                        check runs, recovery time, waivers, and review rounds from the ledger
  fast --expect "<template>" [--timeout s] [--json] [--] [files...]
                                        run the matching STATE.md "fast:" check (default files: changed and untracked); never recorded
  fast --hook --expect "<template>"      PostToolUse handler: reads JSON on stdin, checks the edited file, warns when skipped (check failure exits 2)
  tests [--base <ref>] [--json]         flag deleted tests, fewer tests or assertions, and added skip markers since the base (default: latest v* tag)
  risk [--base <ref>] [--json]          classify the change since the base as low, normal, or high risk
  verdict [--base <ref>] [--json]       check, review, security, and open risks for the current code, to paste into a PR or release notes
  gate ship [--base <ref>] [--json] [--onto <ref>]  release gate by risk tier: check, then review (normal), then security (high), open critical risks;
                                        --onto <ref> (default: origin/HEAD, else main) warns when it moved on in files this change touches
  lint [--notes] [--json]               validate .godpowers/ files (the commit hook runs this)
  doctor [--json] [--local]             installed hosts, hooks, and leftovers (--local checks this directory for OpenCode)
  budget [--json]                       prompt size of the shipped skills and agents

Options: --project <path> (default: nearest directory with .godpowers/), --json, -h, --version
Docs: https://github.com/hannsxpeter/godpowers#readme`;

/**
 * Parse argv into { command, args, opts, runtimes, verifyMode }.
 *
 * `verify` takes its command in one of two forms:
 *   quoted: `verify "npm test" --claim x`   the first argument is the whole
 *           command; later godpowers options still apply
 *   split:  `verify pytest -k "not slow"`   everything after the first word
 *           belongs to the command, including flags such as --timeout
 */
function parseArgs(argv) {
  const opts = {};
  const args = [];
  const runtimes = [];
  let command = null;
  let verifyMode = null;
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (verifyMode === 'split') {
      args.push(token);
      continue;
    }
    if (token === '--') {
      args.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      const flag = eq === -1 ? token.slice(2) : token.slice(2, eq);
      const key = Object.hasOwn(ALIASES, flag) ? ALIASES[flag] : flag;
      if (verifyMode === 'quoted' && !VERIFY_OPTIONS.has(key)) {
        args.push(token);
      } else if (Object.hasOwn(RUNTIMES, key)) {
        if (!runtimes.includes(key)) runtimes.push(key);
      } else if (VALUE_OPTIONS.has(key)) {
        if (['expect', 'expect-tree', 'reviewer'].includes(key) && opts[key] !== undefined) throw new Error(`--${key} may only be passed once`);
        let value;
        if (eq !== -1) value = token.slice(eq + 1);
        else if (i + 1 < argv.length && !(['expect-tree', 'correction', 'reviewer', 'builder', 'covers', 'proposed-path'].includes(key) && argv[i + 1].startsWith('--'))) value = argv[++i];
        else throw new Error(`--${key} needs a value`);
        if (LIST_OPTIONS.has(key)) (opts[key] ??= []).push(value);
        else opts[key] = value;
      } else if (eq !== -1) {
        throw new Error(`--${key} does not take a value`);
      } else {
        opts[key] = true;
      }
      continue;
    }
    if (/^-[a-z]$/.test(token) && !verifyMode) {
      const map = { '-g': 'global', '-l': 'local', '-u': 'uninstall', '-h': 'help', '-v': 'version' };
      if (!map[token]) throw new Error(`unknown option ${token}`);
      opts[map[token]] = true;
      continue;
    }
    if (command === null && args.length === 0) {
      command = token;
      continue;
    }
    args.push(token);
    if (command === 'verify' && !verifyMode) verifyMode = /\s/.test(token) ? 'quoted' : 'split';
  }
  return { command, args, opts, runtimes, verifyMode };
}

/**
 * Quote one shell word so `verify`'s split form runs exactly as it was typed.
 */
function quoteArg(arg) {
  if (/^[A-Za-z0-9_/.,:=@%+-]+$/.test(arg)) return arg;
  if (process.platform === 'win32') return `"${arg.replace(/"/g, '\\"')}"`;
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

/** Rebuild the command string for `verify` from parsed arguments. */
function verifyCommand(parsed) {
  const { args, verifyMode } = parsed;
  if (!args.length) return null;
  if (verifyMode === 'quoted') return [args[0], ...args.slice(1).map(quoteArg)].join(' ');
  return args.map(quoteArg).join(' ');
}

function projectRoot(opts) {
  return opts.project ? path.resolve(String(opts.project)) : findProjectRoot(process.cwd());
}

function hasGitMarker(dir) {
  if (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) dir = fs.realpathSync(dir);
  for (;;) {
    if (fs.lstatSync(path.join(dir, '.git'), { throwIfNoEntry: false })) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

function warnChangedCoverage(io, requested, record) {
  if (!requested) return;
  const retained = new Set(record.covers);
  const ids = requested.filter(token => !retained.has(token)).map(token => token.split('@', 1)[0]);
  if (ids.length) io.err.write(`Warning: PLAN.md links for ${ids.join(', ')} changed. Refresh the tokens and record fresh coverage.\n`);
}

function print(out, value, asJson) {
  out.write(`${asJson ? JSON.stringify(value, null, 2) : value}\n`);
}

/**
 * Stderr lines for files left out of the fast check: names with control
 * characters, and paths that resolve outside the project through a symlink.
 */
function noteUnsafe(result, io) {
  const note = (list, why) => {
    if (!list || !list.length) return;
    io.err.write(`godpowers fast: skipped ${list.length} file(s) ${why}: ${list.map(rel => JSON.stringify(rel)).join(', ')}\n`);
  };
  note(result.unsafe, 'with control characters in the name');
  note(result.escaped, 'that resolve outside the project');
}

/**
 * `fast --hook`: the handler for a PostToolUse hook the user registers. It
 * exits 2 for a failed check, with the output on stderr. Warnings and
 * internal errors go to stderr and exit 0.
 */
async function runFastHook(opts, io) {
  try {
    const root = projectRoot(opts);
    const result = await fastTools.fast(root, {
      expect: opts.expect,
      readHookInput: () => io.readStdin(),
      timeoutSeconds: opts.timeout
    });
    noteUnsafe(result, io);
    if (!result.declared || result.skipped || result.run.ok) return 0;
    const { command, files, run } = result;
    const noun = `${files.length} file${files.length === 1 ? '' : 's'}`;
    const how = run.timedOut ? 'timed out' : `exit ${run.exit}`;
    io.err.write(`${run.tail ? `${run.tail.trimEnd()}\n\n` : ''}godpowers fast FAILED: ${command} (${noun}, ${how})\n`);
    return 2;
  } catch (error) {
    io.err.write(`godpowers fast --hook: skipped (${error.message})\n`);
    return 0;
  }
}

function runInstall(parsed, io) {
  const { opts } = parsed;
  let keys = opts.all ? runtimeKeys() : parsed.runtimes;
  // T3 Code reads its provider's skills. Share that installation and its safety checks.
  if (opts.t3) {
    const providers = ['claude', 'codex'];
    if (Object.keys(opts).some(key => !['t3', 'local', 'global', 'uninstall'].includes(key))
        || keys.some(key => !providers.includes(key)) || parsed.args.length) {
      throw new Error('--t3 supports --claude and --codex, with --global or --local and optional --uninstall');
    }
    if (!keys.length) keys = providers;
  }
  if (!keys.length) {
    if (!io.isTTY) throw new Error('no host selected. Re-run with a target, for example: npx @hxp-tools/godpowers --claude --global');
    keys = ['claude'];
  }
  if (opts.local && opts.global) throw new Error('choose either --local or --global');
  const scope = { local: Boolean(opts.local), srcDir: SRC_DIR };
  for (const key of keys) install.prepareRuntime(key, { ...scope, uninstall: opts.uninstall });
  for (const key of keys) {
    if (opts.uninstall) {
      const result = install.uninstall(key, scope);
      io.out.write(`${result.runtime.name}: ${result.removed.length ? `removed ${result.removed.join(', ')}` : 'nothing to remove'}\n`);
      continue;
    }
    const result = install.install(key, scope);
    io.out.write(`${result.runtime.name}: ${result.skills.length} skills -> ${result.runtime.skillsDir}, ${result.agents.length} agents -> ${result.runtime.agentsDir}\n`);
    if (result.hooks) io.out.write(`  hooks registered in ${result.hooks}${key === 'codex' ? ' (open /hooks in Codex once to trust them)' : ''}\n`);
    if (result.legacy.length) {
      const label = key === 'opencode' ? 'removed old OpenCode files' : 'removed files from earlier versions';
      io.out.write(`  ${label}: ${result.legacy.join(', ')}\n`);
    }
  }
  if (opts.t3) {
    io.out.write(opts.uninstall
      ? 'T3 Code shares these provider installs. Restart the agent session to refresh skills.\n'
      : 'T3 Code: restart the agent session, then use $god-init once per repo and $god for a task.\n');
  } else if (!opts.uninstall && keys.length === 1 && keys[0] === 'opencode') {
    io.out.write('\nRestart OpenCode and ask it to use the god-init skill, then the god skill.\n');
  } else if (!opts.uninstall) io.out.write(`\nDone. In a repo, run /god-init (or: npx @hxp-tools/godpowers init), then /god.\n`);
  return 0;
}

async function runCommand(parsed, io) {
  const { command, args, opts } = parsed;
  const asJson = Boolean(opts.json);
  if (opts['expect-tree'] !== undefined && command !== 'record') throw new Error('--expect-tree only applies to record review --pass or record harden --pass');
  switch (command) {
    case 'help':
      print(io.out, opts.workflow ? fs.readFileSync(path.join(__dirname, 'workflow.md'), 'utf8') : HELP);
      return 0;
    case 'version':
      print(io.out, VERSION);
      return 0;
    case 'init': {
      const root = opts.project ? path.resolve(String(opts.project)) : process.cwd();
      const result = initTools.init(root, { project: opts.name, goal: opts.goal, verify: opts.verify, agentsMd: !opts['no-agents-md'] });
      if (asJson) {
        print(io.out, result, true);
        return result.status === 'legacy' ? 1 : 0;
      }
      if (result.status === 'exists') print(io.out, 'Already initialized: .godpowers/STATE.md exists.');
      else if (result.status === 'legacy') print(io.out, `This is a Godpowers 6 project. Run \`${cliCommand()} migrate --dry-run\` first.`);
      else print(io.out, `Created .godpowers/ (STATE.md, DECISIONS.md, evidence.jsonl). AGENTS.md note: ${result.agents}.\nVerify command: ${result.verify || '(none detected; set "verify:" in STATE.md)'}`);
      return result.status === 'legacy' ? 1 : 0;
    }
    case 'migrate': {
      const root = projectRoot(opts);
      const result = migrateTools.migrate(root, { dryRun: Boolean(opts['dry-run']), agentsMd: !opts['no-agents-md'] });
      if (asJson) {
        print(io.out, result, true);
        return result.ok ? 0 : 1;
      }
      if (!result.ok) {
        print(io.out, `Nothing to migrate: ${result.reason}.`);
        return 1;
      }
      const lines = [
        `${opts['dry-run'] ? 'Would migrate' : 'Migrated'} ${result.project} to the Godpowers 7 layout.`,
        `  stage: ${result.stage}; verify: ${result.verify || '(none detected)'}`,
        `  archive: ${result.moves.length} item(s) -> ${path.relative(root, result.archiveDir)}/`,
        ...result.context.map(a => `  ${a.action} ${a.file}`)
      ];
      if (opts['dry-run']) lines.push('Run again without --dry-run to apply.');
      print(io.out, lines.join('\n'));
      return 0;
    }
    case 'clean': {
      const root = opts.project ? path.resolve(String(opts.project)) : process.cwd();
      const actions = context.cleanLegacy(root, { dryRun: Boolean(opts['dry-run']) });
      if (asJson) print(io.out, actions, true);
      else if (!actions.length) print(io.out, 'No Godpowers 6 instruction blocks found.');
      else print(io.out, `${actions.map(a => `${opts['dry-run'] ? 'would be ' : ''}${a.action} ${a.file}`).join('\n')}`);
      return 0;
    }
    case 'status': {
      const handoff = Boolean(opts.handoff);
      if (!handoff && opts.base !== undefined) throw new Error('status --base requires --handoff');
      const info = status.collect(projectRoot(opts), { handoff, base: opts.base, proposedPaths: opts['proposed-path'] });
      const format = handoff ? status.formatHandoff : status.formatStatus;
      print(io.out, asJson ? info : format(info), asJson);
      return 0;
    }
    case 'verify': {
      const root = projectRoot(opts);
      if (opts.waive !== undefined) {
        if (opts.covers) throw new Error('--covers requires a verification command and cannot be used with --waive');
        const record = evidence.waive(root, opts.waive === true ? '' : opts.waive);
        print(io.out, asJson ? record : `Recorded waiver ${record.id} for the current code.`, asJson);
        return 0;
      }
      const cmd = verifyCommand(parsed);
      if (!cmd || cmd === 'none') throw new Error('verify needs a command passed explicitly, as in godpowers verify "npm test"');
      coverageLinks.validateCovers(root, opts.covers);
      const tree = gitTools.treeFingerprint(root);
      if (tree === null && (process.env.GIT_DIR !== undefined || hasGitMarker(root) || gitTools.isRepo(root))) {
        throw new Error('could not fingerprint the Git worktree. Check Git access and temporary storage before retrying.');
      }
      if (!opts.force) {
        const reused = evidence.findReusable(evidence.readAll(root), tree, cmd);
        if (reused) {
          const priorCoverage = new Set(coverageLinks.validCovers(reused.covers) ? reused.covers : []);
          const coverageNeedsRun = opts.covers && (opts.covers.some(token => !priorCoverage.has(token)) ||
            Boolean(opts.claim && reused.claim !== evidence.redact(opts.claim).slice(0, 500)));
          if (coverageNeedsRun) io.err.write('Run verify with --force to record new requirement links or claims.\n');
          print(io.out, asJson ? { reused: true, record: reused, ...(coverageNeedsRun ? { coverageNeedsRun } : {}) } : `Reused passing record ${ledgerText(reused.id)} from ${ledgerText(reused.time)}: ${plain(cmd)} already passed on this code. Inputs outside git (installed dependencies, environment) are not covered; --force runs it again.`, asJson);
          return 0;
        }
      }
      const { record, run } = await evidence.verify(root, cmd, { claim: opts.claim, timeoutSeconds: opts.timeout, tree, covers: opts.covers });
      warnChangedCoverage(io, opts.covers, record);
      if (asJson) {
        print(io.out, record, true);
        return record.ok ? 0 : 1;
      }
      const verdict = record.ok ? 'PASS' : 'FAIL';
      const failed = record.failedTests
        ? `Failed tests:\n${record.failedTests.map(name => `  ${name}\n`).join('')}${record.moreFailedTests ? '  and more\n' : ''}\n` : '';
      const notes = [
        record.tree ? '' : ' (not a git repo: not bound to code)',
        record.changedDuringRun ? '\nFiles changed while the check ran, so this result covers the code as it was before. Run the same verify command again to cover the current code.' : ''
      ].join('');
      print(io.out, `${run.tail ? `${run.tail.trimEnd()}\n\n` : ''}${failed}${verdict}: ${cmd} (exit ${record.exit}, ${(record.ms / 1000).toFixed(1)}s) recorded as ${record.id}${notes}`);
      return record.ok ? 0 : 1;
    }
    case 'fingerprint': {
      if (args.length || parsed.runtimes.length || Object.keys(opts).some(key => key !== 'json' && key !== 'project')) {
        throw new Error('fingerprint accepts only --json and --project');
      }
      const tree = gitTools.treeFingerprint(projectRoot(opts));
      if (tree === null) throw new Error('could not fingerprint the Git worktree. Check Git access and temporary storage before retrying.');
      print(io.out, asJson ? { tree } : tree, asJson);
      return 0;
    }
    case 'record': {
      const kind = args[0];
      if (Boolean(opts.pass) === Boolean(opts.fail)) throw new Error('record needs exactly one of --pass or --fail');
      const root = projectRoot(opts);
      const readLedger = opts.correction === undefined && !opts['round-stdin'] ? evidence.readAll : evidence.readCorrectionLedger;
      const prior = !asJson && (kind === 'review' || opts['round-stdin']) ? readLedger(root).records : null;
      const before = kind === 'review' && prior ? evidence.reviewHistory(prior) : null;
      let round;
      if (opts['round-stdin']) {
        const raw = io.readStdin(ROUND_BYTES, { strict: true });
        if (raw === null || Buffer.byteLength(raw) > ROUND_BYTES) throw new Error('round JSON exceeds the 64 KiB limit');
        try {
          round = JSON.parse(raw);
        } catch {
          throw new Error('--round-stdin needs one JSON round from stdin');
        }
        if (hasDuplicateKeys(raw)) throw new Error('duplicate keys in round JSON');
      }
      const base = kind === 'review' || opts['round-stdin'] ? gitTools.baseFor(root, opts.base) : null;
      const record = evidence.attest(root, kind, {
        pass: opts.pass === true, summary: opts.summary, dismissed: opts.dismiss, reviewer: opts.reviewer,
        builders: opts.builder, base, expectTree: opts['expect-tree'], corrections: opts.correction, covers: opts.covers, round
      });
      warnChangedCoverage(io, opts.covers, record);
      if (asJson) {
        print(io.out, record, true);
        return 0;
      }
      const lines = [`Recorded ${kind} ${record.verdict} (${record.id}) for the current code.`];
      if (before) {
        lines[0] += ` Review round ${before.rounds.length + 1} since the last pass.`;
        const warning = record.verdict === 'fail' ? reviewTools.roundsWarning(before.failedSinceLastPass + 1) : '';
        if (warning) lines.push(warning);
        const grew = reviewTools.growthWarning(before.rounds[0] || record, record.diff && record.diff.base ? record.diff : null);
        if (grew) lines.push(grew);
      }
      if (round) lines.push(...formatRound(record, prior));
      print(io.out, lines.join('\n'));
      return 0;
    }
    case 'reviews': {
      const root = projectRoot(opts);
      if (opts.corrections) {
        if (args.length || parsed.runtimes.length || Object.keys(opts).some(key => !['corrections', 'json', 'project'].includes(key))) {
          throw new Error('reviews --corrections accepts only --json and --project');
        }
        const { records, problems, ignoredCorrections } = evidence.readCorrectionLedger(root);
        for (const { line, message } of problems) io.err.write(`Warning: evidence ledger line ${line}: ${message}\n`);
        const report = reviewTools.correctionReport(root, records, ignoredCorrections);
        print(io.out, asJson ? report : reviewTools.formatCorrectionReport(report), asJson);
        return 0;
      }
      const history = evidence.reviewHistory(evidence.readAll(root).records);
      const current = reviewTools.currentChange(root, opts.base);
      const growth = reviewTools.growthWarning(history.rounds[0], reviewTools.currentDiff(current));
      print(io.out, asJson ? { ...history, current, growth: growth || null } : reviewTools.formatReviews(history, current), asJson);
      return 0;
    }
    case 'stats': {
      const root = projectRoot(opts);
      const stats = statsTools.compute(evidence.readAll(root).records, { command: (stateStore.read(root) || { data: {} }).data.verify });
      print(io.out, asJson ? stats : statsTools.formatStats(stats), asJson);
      return 0;
    }
    case 'fast': {
      if (opts.hook) return runFastHook(opts, io);
      const root = projectRoot(opts);
      const onRun = asJson ? undefined : (script, files) => io.err.write(`Running: ${script}\n${files ? `  where "$@" is ${JSON.stringify(files)}\n` : ''}`);
      const result = await fastTools.fast(root, { expect: opts.expect, files: args, timeoutSeconds: opts.timeout, onRun });
      noteUnsafe(result, io);
      if (!result.declared) {
        print(io.out, asJson ? { command: null, error: fastTools.HOW_TO_DECLARE } : fastTools.HOW_TO_DECLARE, asJson);
        return 2;
      }
      const { command, files, run } = result;
      if (result.skipped) {
        print(io.out, asJson ? { command, files, exit: 0, ok: true, timedOut: false, ms: 0, tail: '' } : 'No changed files: nothing to check.', asJson);
        return 0;
      }
      if (asJson) {
        print(io.out, { command, files, exit: run.exit, ok: run.ok, timedOut: run.timedOut, ms: run.ms, tail: run.tail }, true);
      } else {
        const noun = `${files.length} file${files.length === 1 ? '' : 's'}`;
        const seconds = (run.ms / 1000).toFixed(1);
        const verdict = run.ok ? `PASS: ${command} (${noun}, ${seconds}s)` : `FAIL: ${command} (${noun}, ${seconds}s, ${run.timedOut ? 'timed out' : `exit ${run.exit}`})`;
        print(io.out, `${run.tail ? `${run.tail.trimEnd()}\n\n` : ''}${verdict}`);
      }
      return run.ok ? 0 : run.exit > 0 ? run.exit : 1;
    }
    case 'tests': {
      const root = projectRoot(opts);
      const base = gitTools.baseFor(root, opts.base);
      if (!base) {
        print(io.out, asJson ? { base: null, findings: [], error: NO_BASE } : NO_BASE, asJson);
        return 2;
      }
      const findings = testGuard.compute(root, base);
      print(io.out, asJson ? { base, findings } : testGuard.formatReport(base, findings), asJson);
      return findings.length ? 1 : 0;
    }
    case 'risk': {
      const root = projectRoot(opts);
      const result = riskTools.classify(root, { base: gitTools.baseFor(root, opts.base) });
      print(io.out, asJson ? result : riskTools.formatRisk(result), asJson);
      return 0;
    }
    case 'verdict': {
      const result = verdictTools.compute(projectRoot(opts), { base: opts.base });
      print(io.out, asJson ? result : verdictTools.format(result), asJson);
      return 0;
    }
    case 'gate': {
      const name = args[0] || 'ship';
      const root = projectRoot(opts);
      if (name === 'stop') {
        const result = gate.stopGate(root);
        print(io.out, asJson ? result : result.block ? result.reason : `ok: ${result.reason}`, asJson);
        return result.block ? 1 : 0;
      }
      if (name !== 'ship') throw new Error('gate must be "ship" or "stop"');
      const result = gate.shipGate(root, { base: opts.base, onto: opts.onto });
      if (asJson) {
        print(io.out, result, true);
        return result.ok ? 0 : 1;
      }
      const mark = { ok: '+', error: 'x', warning: '!' };
      print(io.out, [...result.checks.map(c => `${mark[c.severity]} ${c.name.padEnd(10)} ${c.detail}`), '', result.ok ? 'Ship gate: PASS' : 'Ship gate: BLOCKED'].join('\n'));
      return result.ok ? 0 : 1;
    }
    case 'lint': {
      const result = lint.lintProject(projectRoot(opts));
      print(io.out, asJson ? result : lint.formatLint(result, { showNotes: Boolean(opts.notes) }), asJson);
      return result.errors ? 1 : 0;
    }
    case 'doctor': {
      const local = Boolean(opts.local);
      const base = local && opts.project ? path.resolve(opts.project) : undefined;
      const result = doctorTools.doctor({ srcDir: SRC_DIR, project: projectRoot(opts), local, base });
      print(io.out, asJson ? result : doctorTools.formatDoctor(result), asJson);
      return 0;
    }
    case 'budget': {
      const result = budget.measure(SRC_DIR);
      print(io.out, asJson ? result : budget.formatBudget(result), asJson);
      return result.violations.length ? 1 : 0;
    }
    case 'hook': {
      const input = args[0] === 'user-prompt-submit' ? io.readStdin(2 * 1024 * 1024) : io.readStdin();
      if (input === null) return 0;
      const result = hooks.runHook(args[0], input);
      if (result.stdout) io.out.write(`${result.stdout}\n`);
      return 0;
    }
    default:
      throw new Error(`unknown command "${command}". Run: npx @hxp-tools/godpowers --help`);
  }
}

// Read hook input from fd 0. Touching process.stdin would switch the fd to
// non-blocking mode and make large or late payloads read as empty, so this
// reads the descriptor directly and waits out EAGAIN for up to 10 seconds.
function readStdin(maxBytes = Infinity, { strict = false } = {}) {
  if (tty.isatty(0)) return '';
  const chunks = [];
  let total = 0;
  const buffer = Buffer.alloc(1 << 16);
  const deadline = Date.now() + 10000;
  for (;;) {
    let bytes;
    try {
      bytes = fs.readSync(0, buffer, 0, buffer.length, null);
    } catch (error) {
      if (error.code === 'EAGAIN' && Date.now() < deadline) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        continue;
      }
      if (strict) throw new Error('could not finish reading the round from stdin');
      break;
    }
    if (bytes === 0) break;
    // Drain oversized prompts without retaining more data or parsing a prefix.
    total += bytes;
    if (strict && total > maxBytes) return null;
    if (total <= maxBytes) chunks.push(Buffer.from(buffer.subarray(0, bytes)));
  }
  return total > maxBytes ? null : Buffer.concat(chunks).toString('utf8');
}

async function main(argv = process.argv.slice(2), io = {}) {
  const streams = { out: io.out || process.stdout, err: io.err || process.stderr, isTTY: io.isTTY !== undefined ? io.isTTY : tty.isatty(0), readStdin: io.readStdin || readStdin };
  let parsed;
  try {
    parsed = parseArgs(argv);
    if (parsed.opts.help) {
      print(streams.out, HELP);
      return 0;
    }
    if (parsed.opts.version && !parsed.command) {
      print(streams.out, VERSION);
      return 0;
    }
    if (parsed.command && !COMMANDS.includes(parsed.command)) {
      throw new Error(`unknown command "${parsed.command}". Run: npx @hxp-tools/godpowers --help`);
    }
    if (parsed.opts['proposed-path'] && (parsed.command !== 'status' || !parsed.opts.handoff)) {
      throw new Error('--proposed-path requires status --handoff');
    }
    if (parsed.opts.workflow && parsed.command !== 'help') throw new Error('--workflow requires help');
    if (parsed.opts.correction !== undefined && (parsed.command !== 'record' || parsed.args[0] !== 'review')) {
      throw new Error('--correction only applies to record review');
    }
    if (parsed.opts.builder !== undefined && (parsed.command !== 'record' || parsed.args[0] !== 'review')) {
      throw new Error('--builder only applies to record review');
    }
    if (parsed.opts['round-stdin'] && (parsed.command !== 'record' || parsed.args.length !== 1 ||
        !['review', 'harden'].includes(parsed.args[0]) || !parsed.opts.base)) {
      throw new Error('--round-stdin applies to record review or harden with --base <commit>');
    }
    if (parsed.opts.reviewer !== undefined && (parsed.command !== 'record' || !['review', 'harden'].includes(parsed.args[0]))) {
      throw new Error('--reviewer only applies to record review or harden');
    }
    if (parsed.opts.covers !== undefined && !['verify', 'record'].includes(parsed.command)) {
      throw new Error('--covers only applies to verify or record review --pass');
    }
    if (parsed.opts.corrections && parsed.command !== 'reviews') throw new Error('--corrections only applies to reviews');
    if (!parsed.command) return runInstall(parsed, streams);
    return await runCommand(parsed, streams);
  } catch (error) {
    streams.err.write(`godpowers: ${error.message}\n`);
    return 2;
  }
}

module.exports = { HELP, COMMANDS, parseArgs, quoteArg, verifyCommand, readStdin, main };
