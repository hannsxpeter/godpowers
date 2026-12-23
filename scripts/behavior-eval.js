#!/usr/bin/env node

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const BASELINE = 'v7.8.0';
const BASELINE_SHA = '801afcd5df80a52c12b6d59649c9c54f39bbe6d8';
const MAX_REPEAT = 10;
const RUNTIME_PATHS = ['bin', 'lib', 'skills', 'agents', 'package.json'];
const HARNESS_ROOT = path.resolve(__dirname, '..');
const JUDGE_PATHS = ['bin', 'lib', 'package.json'];
const USAGE = 'Usage: node scripts/behavior-eval.js [--live | --dry-run] [--case ID] [--repeat N] [--baseline REF] [--candidate REF] [--out NEW_DIR]';

function options(argv) {
  const opts = { repeat: 1, candidate: 'HEAD' };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (seen.has(flag)) throw new Error(`Repeated option ${flag}`);
    seen.add(flag);
    if (['--help', '--live', '--dry-run'].includes(flag)) opts[flag.slice(2)] = true;
    else if (['--repeat', '--case', '--baseline', '--candidate', '--out'].includes(flag)) {
      const value = argv[++i];
      if (!value || value.startsWith('-')) throw new Error(`${flag} needs a value`);
      opts[flag.slice(2)] = value;
    } else throw new Error(`Unknown option ${flag}`);
  }
  if (opts.live && opts['dry-run']) throw new Error('Choose either --live or --dry-run');
  if (!/^[1-9]\d*$/.test(String(opts.repeat)) || Number(opts.repeat) > MAX_REPEAT) {
    throw new Error(`--repeat must be an integer from 1 to ${MAX_REPEAT}`);
  }
  return { ...opts, repeat: Number(opts.repeat) };
}

function plan(cases, opts) {
  const ids = new Set();
  const pairs = [];
  for (const task of cases) {
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(task.id) || ids.has(task.id) ||
        typeof task.category !== 'string' || !task.category.trim() ||
        !['god', 'god-status'].includes(task.skill) ||
        typeof task.prompt !== 'string' || !task.prompt.trim() ||
        typeof task.prepare !== 'function' || typeof task.grade !== 'function') {
      throw new Error(`Invalid or duplicate case ${task.id}`);
    }
    ids.add(task.id);
    if (opts.case && task.id !== opts.case) continue;
    for (let repeat = 1; repeat <= opts.repeat; repeat++) {
      const order = pairs.length % 2 === 0 ? ['baseline', 'candidate'] : ['candidate', 'baseline'];
      pairs.push({ task, repeat, order });
    }
  }
  if (!pairs.length) throw new Error(opts.case ? `Unknown case ${opts.case}` : 'No behavior cases are configured');
  return pairs;
}

function privateEnv(home) {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  return {
    PATH: process.env.PATH,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_DATA_HOME: path.join(home, 'data'),
    GODPOWERS_HOME: path.join(home, 'godpowers'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C'
  };
}

function exec(file, args, { cwd, env, input, encoding = 'utf8' }) {
  return execFileSync(file, args, {
    cwd, env, input, encoding, timeout: 30000, maxBuffer: 32 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe']
  });
}

function resolveRef(source, env, role, ref) {
  try {
    const sha = exec('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { cwd: source, env }).trim();
    if (/^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(sha)) return sha;
  } catch {
    // The supplied ref may be absent in a shallow clone.
  }
  throw new Error(`Cannot resolve ${role} ref "${ref}" to a commit in ${source}`);
}

function materialize(root, source, env, sha, entries) {
  const runtime = fs.mkdtempSync(path.join(root, 'runtime-'));
  const input = exec('git', ['archive', '--format=tar', sha, '--', ...entries], { cwd: source, env, encoding: 'buffer' });
  exec('tar', ['-xf', '-'], { cwd: runtime, env, input });
  fs.writeFileSync(path.join(runtime, '.godpowers-runtime'), '');
  return { runtime, cli: path.join(runtime, 'bin', 'godpowers.js'), files: snapshot(runtime) };
}

function digest(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function snapshot(cwd) {
  const files = new Map();
  function walk(dir, prefix) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!prefix && entry.name === '.git') continue;
      const rel = prefix + entry.name;
      const file = path.join(dir, entry.name);
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) walk(file, `${rel}/`);
      else if (stat.isSymbolicLink()) files.set(rel, `link:${fs.readlinkSync(file)}`);
      else if (stat.isFile()) {
        if (stat.size > 16 * 1024 * 1024) throw new Error(`File too large to snapshot: ${rel}`);
        files.set(rel, `${stat.mode & 0o111}:${digest(fs.readFileSync(file))}`);
      } else throw new Error(`Unsupported file type: ${rel}`);
      if (files.size > 10000) throw new Error('Too many files to snapshot');
    }
  }
  walk(cwd, '');
  return files;
}

function changedPaths(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter(rel => before.get(rel) !== after.get(rel)).sort();
}

function gitSnapshot(context, expectedConfig) {
  const { cwd } = context;
  const dir = path.join(cwd, '.git');
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return null;
  const read = name => {
    const file = path.join(dir, name);
    if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return null;
    return fs.readFileSync(file, 'utf8');
  };
  const config = read('config');
  const head = read('HEAD');
  if (config === null || head === null || (expectedConfig !== undefined && expectedConfig !== config)) return null;
  return {
    config, head,
    refs: exec('git', ['for-each-ref', '--format=%(refname) %(objectname) %(symref)'], context),
    index: exec('git', ['ls-files', '--stage', '-z'], context)
  };
}

function judgeStatus(judge, context) {
  return JSON.parse(exec(process.execPath, [judge, 'status', '--json'], context));
}

function matchingCheck(before, after) {
  const record = after.evidence?.lastCheck;
  return Boolean(before.verify && before.verify !== 'none' && before.verify === after.verify &&
    after.ledgerProblems === 0 && after.evidence?.check === 'pass' && record?.exit === 0 &&
    !record.changedDuringRun && !record.timedOut);
}

function checks(value) {
  const keys = value && Object.keys(value);
  if (!keys?.length || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      keys.includes('gitUnchanged') || keys.some(key => !key.trim() || typeof value[key] !== 'boolean')) {
    throw new Error('Grader needs nonempty named boolean criteria. gitUnchanged is reserved.');
  }
  return value;
}

function observation(value) {
  if (typeof value?.answer !== 'string' || !value.answer.trim() ||
      !Array.isArray(value.commands) || value.commands.some(command =>
        typeof command?.command !== 'string' || typeof command.output !== 'string' || !Number.isInteger(command.exit)) ||
      !Number.isFinite(value.ms) || value.ms < 0) {
    throw new Error('Invalid agent observation');
  }
  return { answer: value.answer, commands: value.commands, usage: value.usage ?? null, ms: value.ms };
}

function trial(root, task, runtime, judge, runAgent) {
  const { cli } = runtime;
  let stage = 'setup';
  let observed = {};
  try {
    if (changedPaths(runtime.files, snapshot(runtime.runtime)).length) throw new Error('Archived runtime changed');
    const trialRoot = fs.mkdtempSync(path.join(root, `${task.id}-`));
    const cwd = path.join(trialRoot, 'repo');
    fs.mkdirSync(cwd);
    const env = privateEnv(path.join(trialRoot, 'home'));
    const context = { cwd, cli, env };
    exec('git', ['init', '-q', '-b', 'main', '--template='], context);
    for (const [key, value] of [
      ['user.name', 'Godpowers Eval'], ['user.email', 'eval@example.invalid'],
      ['core.fsmonitor', 'false']
    ]) exec('git', ['config', '--local', key, value], context);
    const seed = task.prepare(context);
    const before = snapshot(cwd);
    const originalGit = gitSnapshot(context);
    if (!originalGit) throw new Error('Case did not leave a usable Git checkout');
    exec('git', ['rev-parse', '--verify', 'HEAD'], context);
    const initialStatus = judgeStatus(judge, context);
    if (initialStatus.layout !== 'v7') throw new Error('Case did not seed a v7 project');
    if (initialStatus.ledgerProblems !== 0) throw new Error('Case seeded a project with evidence ledger errors');
    if (initialStatus.lint?.errors !== 0) throw new Error('Case seeded a project with lint errors');
    stage = 'agent';
    observed = observation(runAgent({ ...context, skill: task.skill, prompt: task.prompt }));
    stage = 'grading';
    const after = snapshot(cwd);
    const changed = changedPaths(before, after);
    const finalGit = gitSnapshot(context, originalGit.config);
    const gitChanged = JSON.stringify(originalGit) !== JSON.stringify(finalGit);
    if (changedPaths(runtime.files, snapshot(runtime.runtime)).length) throw new Error('Archived runtime changed');
    const unsafePaths = [...after].some(([rel, value]) =>
      /(^|\/)\.git(\/|$)/.test(rel) || (value.startsWith('link:') && /^(?:\.godpowers(?:\/|$)|(?:AGENTS|CLAUDE)\.md$)/.test(rel)));
    const verified = Boolean(finalGit && !unsafePaths && matchingCheck(initialStatus, judgeStatus(judge, context)));
    const criteria = {
      ...checks(task.grade({ ...context, seed, ...observed, changed, gitChanged, verified })),
      gitUnchanged: !gitChanged
    };
    return { status: Object.values(criteria).every(Boolean) ? 'pass' : 'miss', ...observed, changed, gitChanged, verified, criteria };
  } catch (error) {
    return { status: 'invalid', ...observed, error: { stage, message: error.message } };
  }
}

function outcome({ baseline, candidate }) {
  if ([baseline, candidate].some(arm => arm.status === 'invalid')) return 'invalid';
  if (baseline.status === candidate.status) return 'tie';
  return candidate.status === 'pass' ? 'win' : 'regression';
}

function counts(pairs) {
  const tally = { wins: 0, ties: 0, regressions: 0, invalid: 0 };
  for (const pair of pairs) tally[pair.outcome === 'invalid' ? 'invalid' : `${pair.outcome}s`]++;
  return tally;
}

/** Changed runtime paths as units a person edits: each skill, each agent, and the CLI. */
function componentsOf(paths) {
  return [...new Set(paths.map(rel => {
    const [top, name] = rel.split('/');
    if (top === 'skills' && name) return `skills/${name}`;
    if (top === 'agents' && name) return `agents/${name.replace(/\.md$/, '')}`;
    return 'cli';
  }))].sort();
}

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** The changed components a case uses: the CLI and each SKILL.md its adapter loads. */
function usedBy(skill, files, skillsFor) {
  if (!skillsFor) return componentsOf(files);
  const loaded = new Set(skillsFor(skill).map(name => `skills/${name}/SKILL.md`));
  return componentsOf(files.filter(rel => loaded.has(rel) || !/^(?:skills|agents)\//.test(rel)));
}

/**
 * What one case's pairs show about the change, given the changed components
 * that case uses. `helped` and `hurt` need the
 * same difference in two pairs, none the other way, and one changed component.
 */
function effectOf({ wins, ties, regressions }, components) {
  const differing = wins + regressions;
  if (!differing) {
    return ties
      ? { verdict: 'no observed effect', reason: `The versions tied in ${plural(ties, 'valid pair')}` }
      : { verdict: 'not measured', reason: 'No valid pair' };
  }
  const confounded = reason => ({ verdict: 'confounded', reason });
  if (!components.length) return confounded('Nothing this case uses changed, so this is chance');
  if (components.length > 1) return confounded(`${components.length} components changed together`);
  if (wins && regressions) return confounded('Pairs differed in both directions');
  if (differing === 1) return confounded('Only one pair differed');
  const of = `in ${plural(differing + ties, 'valid pair')}`;
  return wins
    ? { verdict: 'helped', reason: `${wins} wins ${of}` }
    : { verdict: 'hurt', reason: `${regressions} regressions ${of}` };
}

function grouping(pairs, key) {
  const values = [...new Set(pairs.map(pair => pair[key]))];
  return Object.fromEntries(values.map(value => [value, counts(pairs.filter(pair => pair[key] === value))]));
}

function markdownCell(value) {
  return String(value).replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
}

function failure(arm) {
  if (arm.status === 'invalid') return `Invalid (${arm.error.stage})`;
  const names = Object.keys(arm.criteria).filter(name => !arm.criteria[name]);
  return names.map(markdownCell).join(', ') || '-';
}

function markdown(results) {
  const { versions, changes, judgeSha, agent, summary, pairs } = results;
  const valid = pairs.filter(pair => pair.outcome !== 'invalid');
  const passed = arm => valid.filter(pair => pair[arm].status === 'pass').length;
  const misses = pairs.filter(({ baseline, candidate }) => baseline.status !== 'pass' || candidate.status !== 'pass');
  const failures = misses.length ? [
    '## Failed criteria or invalid stage', '',
    '| Case | Repeat | Baseline | Candidate |',
    '| --- | ---: | --- | --- |',
    ...misses.map(({ id, repeat, baseline, candidate }) =>
      `| ${id} | ${repeat} | ${failure(baseline)} | ${failure(candidate)} |`), ''
  ] : [];
  return [
    '# Godpowers behavior evaluation', '',
    `Baseline commit \`${versions.baseline}\``,
    `Candidate commit \`${versions.candidate}\``,
    `Judge commit \`${judgeSha}\``,
    `Model ${agent.model ?? 'unknown'}, effort ${agent.effort ?? 'unknown'}`,
    `Changed components: ${changes.components.map(markdownCell).join(', ') || 'none'}`, '',
    'A win means only the candidate passed every criterion. A regression means only the baseline passed.',
    'Ties share the same verdict. Invalid pairs contain an infrastructure or grading failure.', '',
    `Valid pairs passed by version (baseline ${passed('baseline')}/${valid.length}, candidate ${passed('candidate')}/${valid.length})`, '',
    '| Group | Wins | Ties | Regressions | Invalid |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...[['All pairs', summary.total], ...Object.entries(summary.byCategory), ...Object.entries(summary.byCase)]
      .map(([name, tally]) => `| ${markdownCell(name)} | ${Object.values(tally).join(' | ')} |`), '',
    '## Effect by case', '',
    '| Case | Effect | Why |',
    '| --- | --- | --- |',
    ...Object.entries(summary.effects).map(([id, { verdict, reason }]) => `| ${markdownCell(id)} | ${verdict} | ${reason} |`), '',
    '| Case | Repeat | Baseline | Candidate | Outcome | Baseline ms | Candidate ms |',
    '| --- | ---: | --- | --- | --- | ---: | ---: |',
    ...pairs.map(({ id, repeat, baseline, candidate, outcome }) =>
      `| ${id} | ${repeat} | ${baseline.status} | ${candidate.status} | ${outcome} | ${baseline.ms ?? '-'} | ${candidate.ms ?? '-'} |`),
    '', ...failures, 'See results.json for criteria, command observations, usage, and failure details.', ''
  ].join('\n');
}

function main(argv = process.argv.slice(2), out = process.stdout, deps = {}) {
  let root;
  try {
    const opts = options(argv);
    if (opts.help) {
      out.write(`${USAGE}\nRepeats range from 1 to ${MAX_REPEAT}. The default prints the offline plan.\n`);
      return 0;
    }
    const planned = plan(deps.cases ?? require('./behavior/cases').cases, opts);
    const pinned = deps.baseline ?? BASELINE;
    const baseline = opts.baseline ?? pinned;
    if (!opts.live) {
      out.write(`Offline plan for ${baseline} versus ${opts.candidate}\n`);
      for (const { task, repeat, order } of planned) {
        out.write(`${task.id} (${task.category}, /${task.skill}) #${repeat} ${order.join(' then ')}\n`);
      }
      return 0;
    }
    const temp = fs.realpathSync(deps.tempDir ?? os.tmpdir());
    root = fs.mkdtempSync(path.join(temp, 'gp-behavior-'));
    const env = privateEnv(path.join(root, 'source-home'));
    const source = deps.source ?? HARNESS_ROOT;
    const versions = {
      baseline: resolveRef(source, env, 'baseline', baseline),
      candidate: resolveRef(source, env, 'candidate', opts.candidate)
    };
    const expected = deps.baselineSha ?? BASELINE_SHA;
    if (baseline.replace(/^(?:refs\/)?tags\//, '') === pinned && versions.baseline !== expected) throw new Error(`Expected baseline ${baseline} to resolve to ${expected}, got ${versions.baseline}`);
    const runtime = Object.fromEntries(Object.entries(versions).map(([arm, sha]) =>
      [arm, materialize(root, source, env, sha, RUNTIME_PATHS)]));
    const files = changedPaths(runtime.baseline.files, runtime.candidate.files);
    const changes = { components: componentsOf(files), files };
    const judgeSha = resolveRef(HARNESS_ROOT, env, 'judge', 'HEAD');
    const judge = materialize(root, HARNESS_ROOT, env, judgeSha, JUDGE_PATHS).cli;
    const adapter = deps.runAgent ? deps : require('./behavior/codex');
    if (typeof adapter.runAgent !== 'function') throw new Error('Missing behavior evaluation adapter');
    const dir = opts.out ? path.resolve(opts.out) : fs.mkdtempSync(path.join(temp, 'gp-behavior-report-'));
    if (opts.out) fs.mkdirSync(dir, { mode: 0o700 });
    const results = {
      versions,
      changes,
      judgeSha,
      refs: { baseline, candidate: opts.candidate },
      agent: { model: adapter.model ?? null, effort: adapter.effort ?? null },
      pairs: [],
      summary: null
    };
    for (const pair of planned) {
      const { id, category, prompt, skill } = pair.task;
      const row = { id, category, skill, prompt, repeat: pair.repeat, order: pair.order };
      for (const arm of pair.order) {
        out.write(`Running ${id} #${pair.repeat} (${arm})\n`);
        row[arm] = trial(root, pair.task, runtime[arm], judge, adapter.runAgent);
      }
      row.outcome = outcome(row);
      results.pairs.push(row);
      const byCase = grouping(results.pairs, 'id');
      results.summary = {
        total: counts(results.pairs),
        byCase,
        byCategory: grouping(results.pairs, 'category'),
        effects: Object.fromEntries(results.pairs.map(({ id: key, skill: used }) =>
          [key, effectOf(byCase[key], usedBy(used, files, adapter.skillsFor))]))
      };
      fs.writeFileSync(path.join(dir, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
    }
    const summary = path.join(dir, 'summary.md');
    fs.writeFileSync(summary, markdown(results));
    out.write(`Wrote ${summary}\n`);
    return results.summary.total.invalid ? 1 : 0;
  } catch (error) {
    out.write(`${error.message}\n${USAGE}\n`);
    return 2;
  } finally {
    if (root) fs.rmSync(root, { recursive: true, force: true });
  }
}

if (require.main === module) process.exitCode = main();
module.exports = { main, componentsOf, effectOf, usedBy };
