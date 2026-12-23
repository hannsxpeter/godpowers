const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const hooks = require('../lib/hooks');
const { stateTemplate } = require('../lib/templates');
const { allowSlowSpawns } = require('./helpers');

const turnTest = (name, body) => test(name, {
  skip: typeof process.getuid !== 'function' ? 'requires Unix temp directory permissions' : false
}, body);

function fixture(t) {
  allowSlowSpawns(t);
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-turn-test-')));
  const root = path.join(base, 'project');
  const temp = path.join(base, 'temp');
  const home = path.join(base, 'home');
  fs.mkdirSync(root);
  fs.mkdirSync(temp, { mode: 0o700 });
  fs.mkdirSync(home, { mode: 0o700 });
  t.mock.method(os, 'homedir', () => home);
  if (process.platform === 'darwin') {
    t.mock.method(require('node:child_process'), 'execFileSync', () => path.join(base, 'missing-system-temp'));
  }
  t.after(() => fs.rmSync(base, { recursive: true }));
  const tmpVar = process.platform === 'win32' ? 'TEMP' : 'TMPDIR';
  const originalTemp = process.env[tmpVar];
  process.env[tmpVar] = temp;
  t.after(() => {
    if (originalTemp === undefined) delete process.env[tmpVar];
    else process.env[tmpVar] = originalTemp;
  });
  const write = (file, contents) => {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, contents);
    return full;
  };
  write('.godpowers/STATE.md', '# State\n\n## Next\n\nCheck the work.\n');
  const run = (event, input = {}) => hooks.runHook(event, JSON.stringify({
    cwd: root, session_id: 'turn-test-session', prompt: 'private prompt text', ...input
  })).stdout;
  return { root, temp, write, run };
}

function git(root, ...args) {
  const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root, encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout.trim();
}

function repo(root) {
  git(root, 'init', '-q', '-b', 'main');
  git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--allow-empty', '-m', 'initial');
}

const prompt = 'user-prompt-submit';
const genericGuidance = 'Check the current request and inspect the project before resuming. The saved Next may be stale.';
const advisory = (signals, guidance = genericGuidance) => JSON.stringify({ hookSpecificOutput: {
  hookEventName: 'UserPromptSubmit',
  additionalContext: `Godpowers: ${signals} changed since the last observation. ${guidance}`
} });

function fullState(overrides = {}) {
  return stateTemplate({
    project: 'Private state heading', goal: 'Private goal', verify: 'private verify command',
    stage: 'build', date: '2026-12-17', now: ['Private progress'], next: ['Private next step'],
    ...overrides
  });
}

function turnMarker(temp) {
  const dir = path.join(temp, `godpowers-turns-${process.getuid()}`);
  return path.join(dir, fs.readdirSync(dir)[0]);
}

turnTest('turn watch ignores updated date changes but reports concurrent plan edits', t => {
  const { write, run } = fixture(t);
  write('.godpowers/STATE.md', fullState());
  assert.equal(run(prompt), '');
  write('.godpowers/STATE.md', fullState({ date: '2026-12-18' }).replace('updated: 2026-12-18', 'updated: "2026-12-18"'));
  assert.equal(run(prompt), '');
  write('.godpowers/STATE.md', fullState({ date: '2026-12-19' }));
  write('.godpowers/PLAN.md', 'Private new plan');
  assert.equal(run(prompt), advisory('plan'));
  assert.equal(run(prompt), '');
});

turnTest('turn watch names changed state fields and uses only fixed guidance', t => {
  const { temp, write, run } = fixture(t);
  const setState = state => write('.godpowers/STATE.md', state);
  const cases = [
    ['goal', fullState({ goal: 'Untrusted goal' }), 'Reconcile the current Goal with the request.'],
    ['now', fullState({ now: ['Untrusted progress'] }), 'Check the work already in progress.'],
    ['next', fullState({ next: ['Untrusted next step'] }), 'Read the current Next before proceeding.'],
    ['verify', fullState({ verify: 'untrusted command' }), 'Confirm the verification command before running it.'],
    ['stage', fullState({ stage: 'review' }), 'Check which workflow step applies.'],
    ['gate', fullState().replace('\nupdated:', '\ngate: off\nupdated:'), 'Check the current gate setting.'],
    ['settings', fullState().replace('\nupdated:', '\nfast: untrusted fast\ndocs: private/**\nrisk: private-config/**\nupdated:'),
      'Review the fast check and path rules.'],
    ['outcome', fullState().replace('\nupdated:', '\noutcome: blocked\nreason: Untrusted reason\nupdated:'),
      'Read the recorded outcome and reason.'],
    ['risks', fullState({ risks: ['- [ ] high: Untrusted risk'] }), 'Review the current risks.']
  ];
  for (const [label, changed, guidance] of cases) {
    setState(fullState());
    assert.equal(run('session-start', { session_id: label }).startsWith('Godpowers:'), true);
    setState(changed);
    assert.equal(run(prompt, { session_id: label }), advisory(label, guidance));
    assert.equal(run(prompt, { session_id: label }), '');
  }
  const dir = path.dirname(turnMarker(temp));
  for (const entry of fs.readdirSync(dir)) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, entry), 'utf8'), /private|untrusted|blocked/i);
  }
});

turnTest('turn watch identifies newly open critical risks even at the same count', t => {
  const { write, run } = fixture(t);
  const first = 'critical: Private first risk';
  const second = 'critical: Private second risk';
  const setRisks = risks => write('.godpowers/STATE.md', fullState({ risks }));
  setRisks([`- [x] ${first}`, `- [x] ${second}`]);
  assert.equal(run(prompt), '');
  setRisks([`- [ ] ${first}`, `- [x] ${second}`]);
  const critical = advisory('open critical risks', 'Review the open critical risks before shipping.');
  assert.equal(run(prompt), critical);
  setRisks([`- [x] ${first}`, `- [ ] ${second}`]);
  assert.equal(run(prompt), critical);
  setRisks([`- [x] ${first}`, `- [x] ${second}`]);
  assert.equal(run(prompt), advisory('risks', 'Review the current risks.'));
  assert.equal(run(prompt), '');
});

turnTest('turn watch combines field advice with an independent note change', t => {
  const { write, run } = fixture(t);
  write('.godpowers/STATE.md', fullState());
  assert.equal(run(prompt), '');
  write('.godpowers/STATE.md', fullState({ date: '2026-12-18', goal: 'Updated goal', next: ['Updated step'] }));
  write('.godpowers/PLAN.md', 'Updated plan');
  assert.equal(run(prompt), advisory('goal, next, plan',
    `${genericGuidance} Reconcile the current Goal with the request. Read the current Next before proceeding.`));
});

turnTest('turn watch keeps generic state advisories for unknown and unreadable details', t => {
  const { write, run } = fixture(t);
  const original = fullState();
  write('.godpowers/STATE.md', original);
  assert.equal(run(prompt), '');
  const changes = [
    original.replace('updated:', 'uncatalogued: Private unknown setting\nupdated:'),
    `${original}\n## Unknown\nPrivate unknown section\n`,
    original.replace('Private progress', 'Private new progress').replace('updated:', 'stage: ship\nupdated:'),
    Buffer.concat([Buffer.from(original), Buffer.from([0xff])]),
    `${original}${'x'.repeat(64 * 1024)}`
  ];
  for (const changed of changes) {
    write('.godpowers/STATE.md', changed);
    assert.equal(run(prompt), advisory('state'));
    assert.equal(run(prompt), '');
    write('.godpowers/STATE.md', original);
    assert.equal(run(prompt), advisory('state'));
  }
});

turnTest('turn watch tracks oversized state by metadata without opening it', t => {
  const { write, run } = fixture(t);
  const state = write('.godpowers/STATE.md', fullState() + 'x'.repeat(64 * 1024));
  let stateOpens = 0;
  const openSync = fs.openSync;
  t.mock.method(fs, 'openSync', (file, flags, mode) => {
    if (file === state && typeof flags === 'number') stateOpens += 1;
    return openSync(file, flags, mode);
  });
  assert.equal(run(prompt), '');
  fs.appendFileSync(state, 'Private tail');
  assert.equal(run(prompt), advisory('state'));
  assert.equal(run(prompt), '');
  assert.equal(stateOpens, 0);
});

turnTest('turn watch upgrades legacy digests and reports changes it cannot classify', t => {
  const { temp, write, run } = fixture(t);
  const original = fullState();
  const digest = createHash('sha256').update(original).digest('hex');
  write('.godpowers/STATE.md', original);
  assert.equal(run(prompt), '');
  const marker = turnMarker(temp);
  const legacy = JSON.stringify(['unknown', 'unknown', 'unknown', digest, null, null]);
  fs.writeFileSync(marker, legacy);
  assert.equal(run(prompt), '');
  write('.godpowers/STATE.md', fullState({ goal: 'First private replacement' }));
  assert.equal(run(prompt), advisory('goal', 'Reconcile the current Goal with the request.'));
  fs.writeFileSync(marker, legacy);
  assert.equal(run(prompt), advisory('state'));
  write('.godpowers/STATE.md', fullState({ goal: 'Second private replacement' }));
  assert.equal(run(prompt), advisory('goal', 'Reconcile the current Goal with the request.'));
});

turnTest('turn watch reports project notes only once and keeps a resumed baseline', t => {
  const { root, write, run } = fixture(t);
  repo(root);
  assert.match(run('session-start'), /^Godpowers:/);
  const session = hooks.sessionPath(root, 'turn-test-session');
  const stopBaseline = fs.readFileSync(session, 'utf8');
  const ledger = write('.godpowers/evidence.jsonl', '');
  write('.godpowers/STATE.md', 'Private state text\n');
  write('.godpowers/PLAN.md', 'Private plan text\n');
  write('.godpowers/DECISIONS.md', 'Private decisions text\n');
  assert.match(run('session-start', { source: 'resume' }), /^Godpowers:/);
  assert.equal(run(prompt), advisory('state, plan, decisions'));
  assert.equal(run(prompt), '');
  assert.equal(fs.readFileSync(session, 'utf8'), stopBaseline);
  assert.equal(fs.readFileSync(ledger, 'utf8'), '');
});

turnTest('turn watch reports branch switches at the same commit, HEAD, and the last fetched target', t => {
  const { root, write, run } = fixture(t);
  repo(root);
  assert.equal(run(prompt), '', 'a first prompt seeds silently');
  write('scratch.txt', 'ordinary worktree changes are outside the turn watch');
  assert.equal(run(prompt), '');
  git(root, 'switch', '-q', '-c', 'untrusted-branch-name');
  assert.equal(run(prompt), advisory('branch'));
  git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--allow-empty', '-m', 'new head');
  assert.equal(run(prompt), advisory('HEAD'));
  git(root, 'update-ref', 'refs/remotes/origin/untrusted-target', 'HEAD');
  git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/untrusted-target');
  assert.equal(run(prompt), advisory('target ref'));
  git(root, 'update-ref', 'refs/remotes/origin/untrusted-target', 'HEAD^');
  assert.equal(run(prompt), advisory('target ref'));
  git(root, 'switch', '-q', '--detach', 'HEAD');
  assert.equal(run(prompt), advisory('branch'));
  assert.equal(run(prompt), '');
});

turnTest('turn watch fills unknown Git refs silently and retains known refs during failures', t => {
  const { root, temp, write, run } = fixture(t);
  repo(root);
  const savedPath = process.env.PATH;
  function withoutGit(action) {
    process.env.PATH = temp;
    try {
      return action();
    } finally {
      if (savedPath === undefined) delete process.env.PATH;
      else process.env.PATH = savedPath;
    }
  }

  assert.equal(withoutGit(() => run(prompt)), '');
  write('.godpowers/PLAN.md', 'Plan written before Git returned');
  assert.equal(run(prompt), advisory('plan'), 'first successful Git read is silent');
  assert.equal(run(prompt), '');
  const quietRecovery = () => run(prompt, { session_id: 'quiet-recovery' });
  assert.equal(withoutGit(quietRecovery), '');
  assert.equal(quietRecovery(), '');
  git(root, 'switch', '-q', '-c', 'changed-during-outage');
  write('.godpowers/STATE.md', 'State written while Git was unavailable');
  assert.equal(withoutGit(() => run(prompt)), advisory('state'));
  assert.equal(run(prompt), advisory('branch'), 'Git recovery compares against the last known refs');
  assert.equal(quietRecovery(), advisory('branch, state'), 'silent recovery saved the initial Git refs');
  assert.equal(run(prompt), '');
});

turnTest('turn watch is silent for invalid input and isolates non-Git sessions', t => {
  const { root, write, run } = fixture(t);
  for (const stdin of ['{invalid', 'null', '[]', JSON.stringify({ cwd: [], session_id: 'invalid' }), ' '.repeat(2 * 1024 * 1024 + 1)]) {
    assert.equal(hooks.runHook(prompt, stdin).stdout, '');
  }
  assert.equal(run(prompt, { cwd: path.dirname(root) }), '');
  assert.equal(run(prompt), '');
  write('.godpowers/PLAN.md', 'One of these sessions has prior context');
  assert.equal(run(prompt, { session_id: 'another-session' }), '');
  for (const session_id of [null, [], 'a/b', 'a'.repeat(129)]) assert.equal(run(prompt, { session_id }), '');
  assert.equal(run(prompt), advisory('plan'));
  assert.equal(run(prompt, { session_id: 'another-session' }), '');
});

turnTest('turn watch ignores hostile temp entries and releases its exclusive lock', t => {
  const { temp, write, run } = fixture(t);
  const dir = path.join(temp, `godpowers-turns-${process.getuid()}`);
  const outside = path.join(temp, 'outside');
  fs.mkdirSync(outside, { mode: 0o700 });
  fs.symlinkSync(outside, dir, 'dir');
  assert.equal(run(prompt), '');
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.unlinkSync(dir);
  fs.mkdirSync(dir, { mode: 0o700 });
  fs.chmodSync(dir, 0o777);
  assert.equal(run(prompt), '');
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.chmodSync(dir, 0o700);
  assert.equal(run(prompt), '');
  const entries = fs.readdirSync(dir);
  assert.equal(entries.length, 1);
  assert.match(entries[0], /^[0-9a-f]{64}\.json$/);
  const marker = path.join(dir, entries[0]);
  assert.equal(fs.statSync(marker).mode & 0o777, 0o600);
  const markerText = fs.readFileSync(marker, 'utf8');
  assert.equal(markerText.includes('private prompt text'), false);
  assert.equal(markerText.includes('Check the work.'), false);
  assert.match(markerText, /^\["unknown","unknown","unknown","[0-9a-f]{64}",null,null\]$/);

  const lock = `${marker}.lock`;
  fs.mkdirSync(lock);
  write('.godpowers/STATE.md', 'State updated while locked');
  assert.equal(run(prompt), '');
  assert.equal(fs.readFileSync(marker, 'utf8'), markerText);
  fs.rmdirSync(lock);
  assert.equal(run(prompt), advisory('state'));
  assert.deepEqual(fs.readdirSync(dir), entries, 'the lock and scratch are gone');

  const untouched = path.join(outside, 'untouched');
  fs.writeFileSync(untouched, markerText, { mode: 0o600 });
  fs.unlinkSync(marker);
  fs.symlinkSync(untouched, marker);
  assert.equal(run(prompt), '');
  assert.equal(fs.readFileSync(untouched, 'utf8'), markerText);
  assert.equal(fs.readlinkSync(marker), untouched);
});

turnTest('turn watch records note deletion and uses a bounded signal for large notes', t => {
  const { write, run } = fixture(t);
  const originalBytes = Buffer.alloc(256 * 1024, 120);
  const plan = write('.godpowers/PLAN.md', originalBytes);
  assert.equal(run(prompt), '');
  fs.appendFileSync(plan, 'changed after the bounded prefix');
  assert.equal(run(prompt), advisory('plan'));
  fs.unlinkSync(plan);
  assert.equal(run(prompt), advisory('plan'));
  assert.equal(run(prompt), '');
});

turnTest('turn watch only issues local Git plumbing and sanitizes helper configuration', t => {
  const { root, write, run } = fixture(t);
  const runner = write('fake-bin/git', `#!/bin/sh
printf '%s|%s|%s|%s|%s|%s\\n' "$GIT_OPTIONAL_LOCKS" "$GIT_NO_LAZY_FETCH" "$GIT_ALLOW_PROTOCOL" "$GIT_CONFIG_GLOBAL" "$GIT_CONFIG_COUNT" "$*" >> git-calls
if [ "$9" = symbolic-ref ]; then
  printf 'refs/heads/secret-branch\\n'
  exit 0
fi
exit 1
`);
  fs.chmodSync(runner, 0o700);
  const startup = spawnSync(runner, [], { cwd: root, timeout: 5000, maxBuffer: 8192 });
  assert.equal(startup.status, 1, startup.error?.message);
  write('git-calls', '');
  const savedPath = process.env.PATH;
  const savedGitConfigCount = process.env.GIT_CONFIG_COUNT;
  process.env.PATH = path.dirname(runner);
  process.env.GIT_CONFIG_COUNT = '1';
  t.after(() => {
    if (savedPath === undefined) delete process.env.PATH;
    else process.env.PATH = savedPath;
    if (savedGitConfigCount === undefined) delete process.env.GIT_CONFIG_COUNT;
    else process.env.GIT_CONFIG_COUNT = savedGitConfigCount;
  });
  assert.equal(run(prompt), '');
  assert.equal(run(prompt), '');
  const prefix = `0|1||${os.devNull}||--no-pager --no-replace-objects -c core.fsmonitor=false -c core.hooksPath=${os.devNull} -c core.preloadIndex=false `;
  const calls = [
    'symbolic-ref --quiet HEAD',
    'rev-parse --verify --quiet --end-of-options HEAD',
    'rev-parse --verify --quiet --end-of-options refs/remotes/origin/HEAD',
    'rev-parse --verify --quiet --end-of-options refs/heads/main'
  ].map(args => prefix + args);
  assert.deepEqual(fs.readFileSync(path.join(root, 'git-calls'), 'utf8').trimEnd().split('\n'), [...calls, ...calls]);
});
