const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const hooks = require('../lib/hooks');
const evidence = require('../lib/evidence');
const { git, tempDir, write, stateText, v7Repo, isolateHookFiles, allowSlowSpawns } = require('./helpers');

test.beforeEach(isolateHookFiles);

function replaceMethod(target, name, value) {
  const original = target[name];
  target[name] = value;
  return () => { target[name] = original; };
}

function withoutHomeStorage(t) {
  const missing = path.join(os.homedir(), 'missing');
  t.after(replaceMethod(os, 'homedir', () => missing));
  if (process.platform === 'win32') t.after(replaceMethod(os, 'userInfo', () => ({ homedir: missing })));
}

let counter = 0;
const sessionId = () => `test-${process.pid}-${Date.now()}-${counter++}`;
const run = (event, input) => {
  const { stdout } = hooks.runHook(event, JSON.stringify(input));
  return stdout ? (stdout.startsWith('{') ? JSON.parse(stdout) : stdout) : null;
};

test('session-start prints a brief for 7.x, a hint for 6.x, and nothing elsewhere', () => {
  const root = v7Repo();
  const id = sessionId();
  const brief = run('session-start', { cwd: root, session_id: id, source: 'startup' });
  assert.match(brief, /^Godpowers: demo \| stage build \| checks none on current code \| open risks: none/);
  assert.match(brief, /\nGoal: Ship a demo\.\nRecorded Next \(context only\): Run \/god with the goal/);
  assert.doesNotMatch(brief, /predates HEAD/);
  const session = hooks.readSession(root, id);
  assert.match(session.baseline.fingerprint, /^[0-9a-f]{64}$/);
  assert.ok(session.baseline.files['src/app.js']);
  write(root, 'src/app.js', 'changed later');
  run('session-start', { cwd: root, session_id: id, source: 'resume' });
  assert.equal(hooks.readSession(root, id).baseline.fingerprint, session.baseline.fingerprint, 'resume keeps the original baseline');
  const v6 = tempDir();
  write(v6, '.godpowers/state.json', '{}');
  assert.match(run('session-start', { cwd: v6, session_id: sessionId() }), /6\.x layout/);
  assert.equal(run('session-start', { cwd: tempDir(), session_id: sessionId() }), null);
});

test('session-start keeps the project brief when baseline storage is unavailable', t => {
  if (process.getuid) withoutHomeStorage(t);
  const root = v7Repo();
  const id = sessionId();
  const file = hooks.sessionPath(root, id);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source, destination) => {
    if (destination === file) throw new Error('private storage error detail');
    return rename(source, destination);
  });
  const brief = run('session-start', { cwd: root, session_id: id });
  assert.match(brief, /^Godpowers: demo/);
  assert.match(brief, /Recorded Next \(context only\): Run \/god with the goal/);
  assert.match(brief, /^Warning: Godpowers could not save the Stop session baseline\.$/m);
  assert.doesNotMatch(brief, /private storage error detail/);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), []);
});

test('session-start flags an older saved Next without claiming the step is finished', t => {
  const root = v7Repo({ next: ['Check the export.'] });
  const id = sessionId();
  allowSlowSpawns(t);
  write(root, 'src/app.js', 'module.exports = 2;\n');
  git(root, 'commit', '-qam', 'change the export');
  const brief = run('session-start', { cwd: root, session_id: id });
  assert.match(brief, /^Warning: The saved STATE\.md predates HEAD\. Check current code and evidence before following the recorded Next\.$/m);
  assert.match(brief, /^Recorded Next \(context only\): Check the export\.$/m);
});

test('stop nudges once per tree, in the shape each host expects', async () => {
  const root = v7Repo();
  const id = sessionId();
  run('session-start', { cwd: root, session_id: id });
  assert.equal(run('stop', { cwd: root, session_id: id, stop_hook_active: false }), null, 'no change, no nudge');
  write(root, 'src/app.js', 'module.exports = 2;\n');
  const claude = run('stop', { cwd: root, session_id: id, stop_hook_active: false });
  assert.equal(claude.hookSpecificOutput.hookEventName, 'Stop');
  assert.match(claude.hookSpecificOutput.additionalContext, /Godpowers gate/);
  const repeat = run('stop', { cwd: root, session_id: id, stop_hook_active: true });
  assert.match(repeat.systemMessage, /without a passing check/);
  assert.equal(run('stop', { cwd: root, session_id: id, stop_hook_active: false }), null, 'a later turn on the same code is not nudged again');
  const file = hooks.sessionPath(root, id);
  if (process.getuid) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const codexId = sessionId();
  run('session-start', { cwd: root, session_id: codexId });
  write(root, 'src/app.js', 'module.exports = 3;\n');
  const codex = run('stop', { cwd: root, session_id: codexId, turn_id: 't1', stop_hook_active: false });
  assert.equal(codex.decision, 'block');
  assert.match(codex.reason, /verify/);
  await evidence.verify(root, 'node -e "process.exit(0)"');
  assert.equal(run('stop', { cwd: root, session_id: codexId, turn_id: 't2' }), null);
});

test('stop does nothing for 6.x projects or when the gate is off', () => {
  const v6 = tempDir();
  write(v6, '.godpowers/state.json', '{}');
  assert.equal(run('stop', { cwd: v6, session_id: sessionId() }), null);
  const root = v7Repo();
  write(root, '.godpowers/STATE.md', stateText().replace('stage: build', 'stage: build\ngate: off'));
  write(root, 'src/app.js', 'changed');
  assert.equal(run('stop', { cwd: root, session_id: sessionId() }), null);
});

test('pre-tool-use blocks commits only while lint has errors', () => {
  const root = v7Repo();
  const commit = { cwd: root, tool_name: 'Bash', tool_input: { command: 'git add -A && git commit -m "x"' } };
  assert.equal(run('pre-tool-use', commit), null);
  write(root, '.godpowers/STATE.md', stateText({ risks: ['- critical: not a checkbox'] }));
  const denied = run('pre-tool-use', commit);
  assert.equal(denied.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(denied.hookSpecificOutput.permissionDecisionReason, /godpowers lint found 1 error/);
  assert.equal(run('pre-tool-use', { ...commit, tool_input: { command: 'npm test' } }), null);
  assert.equal(run('pre-tool-use', { ...commit, tool_name: 'Edit' }), null);
  assert.equal(run('pre-tool-use', { ...commit, tool_input: {} }), null);
  assert.equal(run('pre-tool-use', { ...commit, cwd: tempDir() }), null);
  process.env.GODPOWERS_GATE = 'off';
  try {
    assert.equal(run('pre-tool-use', commit), null);
  } finally {
    delete process.env.GODPOWERS_GATE;
  }
  for (const yes of ['git commit -m x', 'git add -A && git commit', 'git -C sub commit -m x', 'git --no-pager commit --amend', '(cd a; git -c user.name=x commit)']) {
    assert.ok(hooks.COMMIT_RE.test(yes), yes);
  }
  for (const no of ['git log --grep commit', 'git commit-tree abc', 'echo commit', 'legit commit']) {
    assert.ok(!hooks.COMMIT_RE.test(no), no);
  }
});

test('hooks fail open with a system message on bad input or unknown events', () => {
  assert.match(JSON.parse(hooks.runHook('stop', '{not json').stdout).systemMessage, /stop hook error/);
  assert.match(JSON.parse(hooks.runHook('nope', '{}').stdout).systemMessage, /unknown hook "nope"/);
  const saved = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = tempDir();
  try {
    assert.equal(hooks.runHook('stop', '').stdout, '', 'empty input falls back to CLAUDE_PROJECT_DIR');
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_PROJECT_DIR;
    else process.env.CLAUDE_PROJECT_DIR = saved;
  }
  const root = tempDir();
  const file = hooks.sessionPath(root, 'weird/../id');
  assert.ok(!file.includes('/../id'));
  hooks.writeSession(root, 'weird/../id', { ok: true });
  assert.deepEqual(hooks.readSession(root, 'weird/../id'), { ok: true });
  fs.rmSync(file);
});

test('old session files are pruned', () => {
  const root = tempDir();
  hooks.writeSession(root, 'old-session', { baseline: null });
  const file = hooks.sessionPath(root, 'old-session');
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  fs.utimesSync(file, old, old);
  hooks.pruneSessions();
  assert.equal(fs.existsSync(file), false);
});

const posixTest = (name, body) => test(name, { skip: typeof process.getuid !== 'function' }, body);

posixTest('session storage is scoped to the current user and refuses unsafe directories', t => {
  withoutHomeStorage(t);
  const root = v7Repo();
  const id = sessionId();
  const file = hooks.sessionPath(root, id);
  const projectDir = path.dirname(file);
  const dir = path.dirname(projectDir);
  assert.equal(path.basename(dir), `godpowers-sessions-${process.getuid()}`);
  hooks.writeSession(root, id, { baseline: null });
  for (const privateDir of [dir, projectDir]) {
    assert.equal(fs.statSync(privateDir).mode & 0o777, 0o700);
    fs.chmodSync(privateDir, 0o777);
    try {
      assert.equal(hooks.readSession(root, id), null);
      assert.throws(() => hooks.writeSession(root, id, { baseline: 'changed' }), /unsafe.*directory/i);
      assert.match(run('session-start', { cwd: root, session_id: id }), /Warning: Godpowers could not save the Stop session baseline/);
    } finally {
      fs.chmodSync(privateDir, 0o700);
    }
    assert.deepEqual(hooks.readSession(root, id), { baseline: null });
  }
  fs.chmodSync(os.tmpdir(), 0o777);
  try {
    assert.equal(hooks.readSession(root, id), null);
    assert.throws(() => hooks.writeSession(root, id, {}), /unsafe.*directory/i);
  } finally {
    fs.chmodSync(os.tmpdir(), 0o700);
  }
});

posixTest('session storage skips unsafe files and paths during reads, writes, and pruning', t => {
  withoutHomeStorage(t);
  const root = v7Repo();
  const id = sessionId();
  const file = hooks.sessionPath(root, id);
  const projectDir = path.dirname(file);
  const dir = path.dirname(projectDir);
  const outside = tempDir();
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  const untouched = path.join(outside, path.basename(file));
  fs.writeFileSync(untouched, '{"baseline":null}', { mode: 0o600 });
  fs.utimesSync(untouched, old, old);
  fs.mkdirSync(dir, { mode: 0o700 });
  fs.symlinkSync(outside, projectDir, 'dir');
  assert.equal(hooks.readSession(root, id), null);
  assert.throws(() => hooks.writeSession(root, id, {}), /unsafe.*directory/i);
  hooks.pruneSessions();
  assert.equal(fs.readFileSync(untouched, 'utf8'), '{"baseline":null}');
  fs.unlinkSync(projectDir);
  fs.mkdirSync(projectDir, { mode: 0o700 });
  for (const link of [fs.symlinkSync, fs.linkSync]) {
    link(untouched, file);
    assert.equal(hooks.readSession(root, id), null);
    assert.throws(() => hooks.writeSession(root, id, {}), /unsafe.*file/i);
    hooks.pruneSessions();
    assert.ok(fs.lstatSync(file));
    fs.unlinkSync(file);
  }
  hooks.writeSession(root, id, { baseline: null });
  fs.chmodSync(file, 0o666);
  fs.utimesSync(file, old, old);
  assert.equal(hooks.readSession(root, id), null);
  assert.throws(() => hooks.writeSession(root, id, {}), /unsafe.*file/i);
  hooks.pruneSessions();
  assert.equal(fs.readFileSync(file, 'utf8'), '{"baseline":null}');
  write(root, 'src/app.js', 'edited');
  const stop = run('stop', { cwd: root, session_id: id, turn_id: 'finish' });
  assert.match(stop.systemMessage, /stop hook error/);
  assert.equal(stop.decision, undefined);
});

posixTest('session reads and writes refuse entries attributed to a different user', t => {
  withoutHomeStorage(t);
  const root = tempDir();
  const id = sessionId();
  hooks.writeSession(root, id, { baseline: null });
  const file = hooks.sessionPath(root, id);
  const lstat = fs.lstatSync;
  let foreign;
  t.mock.method(fs, 'lstatSync', (target, options) => {
    const stat = lstat(target, options);
    if (target === foreign) stat.uid = options?.bigint ? stat.uid + 1n : stat.uid + 1;
    return stat;
  });
  for (const target of [path.dirname(path.dirname(file)), path.dirname(file), file]) {
    foreign = target;
    assert.equal(hooks.readSession(root, id), null);
    assert.throws(() => hooks.writeSession(root, id, {}), /unsafe session/i);
  }
  foreign = undefined;
  assert.deepEqual(hooks.readSession(root, id), { baseline: null });
});

posixTest('session reads refuse a file replaced between the path check and open', t => {
  const root = tempDir();
  const id = sessionId();
  hooks.writeSession(root, id, { baseline: null });
  const file = hooks.sessionPath(root, id);
  const other = path.join(root, 'other.json');
  fs.writeFileSync(other, '{"baseline":"replacement"}', { mode: 0o600 });
  const open = fs.openSync;
  t.mock.method(fs, 'openSync', (target, flags, mode) => open(target === file ? other : target, flags, mode));
  assert.equal(hooks.readSession(root, id), null);
});

test('session storage refuses relative and filesystem root temp paths', t => {
  withoutHomeStorage(t);
  const root = tempDir();
  const actualTemp = os.tmpdir();
  const filesystemRoot = path.parse(actualTemp).root;
  const tempDescriptor = Object.getOwnPropertyDescriptor(os, 'tmpdir');
  const mkdir = t.mock.method(fs, 'mkdirSync', () => {
    throw new Error('Refused temporary paths must never reach mkdir');
  });
  try {
    for (const unsafe of ['relative-temp', filesystemRoot]) {
      Object.defineProperty(os, 'tmpdir', { ...tempDescriptor, value: () => unsafe });
      assert.equal(hooks.readSession(root, 'id'), null);
      assert.throws(() => require('../lib/private-temp').tempRoot(process.getuid?.()), /unsafe temporary directory/i);
      assert.throws(() => hooks.writeSession(root, 'id', {}), process.getuid ? /unsafe temporary directory/i : /ENOENT/);
      assert.doesNotThrow(() => hooks.pruneSessions());
      assert.equal(mkdir.mock.callCount(), 0);
      assert.deepEqual(fs.readdirSync(actualTemp), [path.basename(root)]);
    }
  } finally {
    Object.defineProperty(os, 'tmpdir', tempDescriptor);
  }
});

test('session writes discard partial scratch data and preserve the previous baseline', t => {
  if (process.getuid) withoutHomeStorage(t);
  const root = tempDir();
  const id = sessionId();
  hooks.writeSession(root, id, { baseline: null });
  const file = hooks.sessionPath(root, id);
  const write = fs.writeFileSync;
  const writeFailure = new Error('session write failure');
  t.mock.method(fs, 'writeFileSync', (target, data) => {
    if (typeof target === 'number') {
      write(target, 'partial data');
      throw writeFailure;
    }
    return write(target, data);
  });
  assert.throws(() => hooks.writeSession(root, id, { baseline: 'next' }), error => error === writeFailure);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), [path.basename(file)]);
  assert.deepEqual(hooks.readSession(root, id), { baseline: null });
});

test('session writes preserve the storage error when scratch cleanup fails', t => {
  if (process.getuid) withoutHomeStorage(t);
  const root = tempDir();
  const id = sessionId();
  const file = hooks.sessionPath(root, id);
  const renameFailure = new Error('session rename failure');
  const rename = fs.renameSync;
  const unlink = fs.unlinkSync;
  let scratch;
  t.mock.method(fs, 'renameSync', (source, destination) => {
    if (destination === file) {
      scratch = source;
      throw renameFailure;
    }
    return rename(source, destination);
  });
  const mock = t.mock.method(fs, 'unlinkSync', target => {
    if (target === scratch) throw new Error('scratch cleanup failure');
    return unlink(target);
  });
  try {
    assert.throws(() => hooks.writeSession(root, id, {}), error => error === renameFailure);
  } finally {
    mock.mock.restore();
    if (scratch) unlink(scratch);
  }
});

posixTest('a missing temp directory uses the home baseline for resume, Stop, and pruning', t => {
  const root = v7Repo();
  const id = sessionId();
  const missing = path.join(os.tmpdir(), 'missing');
  const restoreTemp = replaceMethod(os, 'tmpdir', () => missing);
  t.after(restoreTemp);
  const start = () => run('session-start', { cwd: root, session_id: id, source: 'resume' });
  const stop = active => run('stop', { cwd: root, session_id: id, turn_id: 'finish', stop_hook_active: active });

  const brief = start();
  assert.match(brief, /^Godpowers: demo/);
  assert.doesNotMatch(brief, /could not save/);
  const baseline = hooks.readSession(root, id).baseline;
  const file = hooks.sessionPath(root, id);
  const dir = path.join(os.homedir(), '.godpowers-sessions');
  assert.equal(path.dirname(path.dirname(file)), dir);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.existsSync(missing), false);

  restoreTemp();
  write(root, 'src/app.js', 'changed before resuming');
  assert.doesNotMatch(start(), /could not save/);
  assert.deepEqual(hooks.readSession(root, id).baseline, baseline);
  assert.equal(stop(false).decision, 'block');
  assert.match(stop(true).systemMessage, /without a passing check/);
  assert.equal(stop(false), null);

  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  fs.utimesSync(file, old, old);
  hooks.pruneSessions(root);
  assert.equal(fs.existsSync(file), false);
});

posixTest('unsafe temp storage cannot provide or receive session state when using home storage', t => {
  const root = tempDir();
  const id = sessionId();
  const file = hooks.sessionPath(root, id);
  const tempStorage = path.dirname(path.dirname(file));
  const outside = tempDir();
  const outsideFile = write(outside, path.relative(tempStorage, file), '{"baseline":"untrusted"}');
  fs.chmodSync(path.dirname(outsideFile), 0o700);
  fs.chmodSync(outsideFile, 0o600);
  fs.symlinkSync(outside, tempStorage, 'dir');
  assert.equal(hooks.readSession(root, id), null);
  assert.doesNotThrow(() => hooks.writeSession(root, id, { baseline: 'trusted' }));
  assert.deepEqual(hooks.readSession(root, id), { baseline: 'trusted' });
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), '{"baseline":"untrusted"}');
  fs.unlinkSync(tempStorage);

  fs.chmodSync(os.tmpdir(), 0o777);
  try {
    assert.doesNotThrow(() => hooks.writeSession(root, 'unsafe-parent', { baseline: 'safe copy' }));
    assert.deepEqual(hooks.readSession(root, 'unsafe-parent'), { baseline: 'safe copy' });
    assert.equal(fs.existsSync(tempStorage), false);
  } finally {
    fs.chmodSync(os.tmpdir(), 0o700);
  }
});

posixTest('a temp write failure carries the updated session forward in home storage', t => {
  const root = tempDir();
  const id = sessionId();
  const baseline = { tree: 'original' };
  hooks.writeSession(root, id, { baseline, nudged: [] });
  const oldFile = hooks.sessionPath(root, id);
  const rename = fs.renameSync;
  const failure = t.mock.method(fs, 'renameSync', (source, destination) => {
    if (destination === oldFile) throw Object.assign(new Error('storage unavailable'), { code: 'EROFS' });
    return rename(source, destination);
  });
  const updated = { baseline, nudged: ['changed'] };
  assert.doesNotThrow(() => hooks.writeSession(root, id, updated));
  failure.mock.restore();
  assert.deepEqual(JSON.parse(fs.readFileSync(oldFile, 'utf8')), { baseline, nudged: [] });
  assert.deepEqual(hooks.readSession(root, id), updated);
  assert.deepEqual(fs.readdirSync(path.dirname(oldFile)), [path.basename(oldFile)]);
});

posixTest('home fallback refuses a writable, foreign, linked or in-project home', t => {
  const root = tempDir();
  const id = sessionId();
  const home = os.homedir();
  const redirected = path.join(path.dirname(home), 'redirected');
  fs.symlinkSync(home, redirected, 'dir');
  const missing = path.join(os.tmpdir(), 'missing');
  t.after(replaceMethod(os, 'tmpdir', () => missing));
  fs.chmodSync(home, 0o777);
  assert.throws(() => hooks.writeSession(root, id, {}));
  fs.chmodSync(home, 0o700);

  const lstat = fs.lstatSync;
  const foreign = t.mock.method(fs, 'lstatSync', (target, options) => {
    const stat = lstat(target, options);
    if (target === home) stat.uid += 1;
    return stat;
  });
  assert.throws(() => hooks.writeSession(root, id, {}));
  foreign.mock.restore();

  for (const unsafe of [redirected, root]) {
    const restoreHome = replaceMethod(os, 'homedir', () => unsafe);
    try {
      assert.throws(() => hooks.writeSession(root, id, {}));
      assert.equal(hooks.readSession(root, id), null);
    } finally {
      restoreHome();
    }
  }
  assert.equal(fs.existsSync(path.join(root, '.godpowers-sessions')), false);
  assert.equal(fs.existsSync(path.join(home, '.godpowers-sessions')), false);
});

test('macOS falls back to its private OS temp directory when configured temp and home are unsafe', {
  skip: process.platform !== 'darwin'
}, t => {
  const root = tempDir();
  const id = sessionId();
  const systemTemp = tempDir();
  const missing = path.join(os.tmpdir(), 'missing');
  withoutHomeStorage(t);
  t.after(replaceMethod(os, 'tmpdir', () => missing));
  t.after(replaceMethod(require('node:child_process'), 'execFileSync', (cmd, args, options) => {
    assert.equal(cmd, '/usr/bin/getconf');
    assert.deepEqual(args, ['DARWIN_USER_TEMP_DIR']);
    assert.ok(options.timeout > 0);
    return `${systemTemp}\n`;
  }));

  fs.chmodSync(systemTemp, 0o775);
  assert.throws(() => hooks.writeSession(root, id, {}));
  assert.equal(fs.existsSync(path.join(systemTemp, '.godpowers-sessions')), false);
  fs.chmodSync(systemTemp, 0o700);
  hooks.writeSession(root, id, { baseline: 'system copy' });
  assert.equal(path.dirname(path.dirname(hooks.sessionPath(root, id))), path.join(systemTemp, '.godpowers-sessions'));
  assert.deepEqual(hooks.readSession(root, id), { baseline: 'system copy' });
});

posixTest('private Git scratch stays outside the checkout and uses home when temp cannot be used', () => {
  const { makePrivateScratch } = require('../lib/private-temp');
  const checkout = tempDir();
  const temp = os.tmpdir();
  const home = os.homedir();
  const primary = makePrivateScratch(checkout);
  assert.equal(path.dirname(primary), temp);
  assert.equal(fs.statSync(primary).mode & 0o777, 0o700);

  for (const invalid of [checkout, path.join(temp, 'missing')]) {
    const restoreTemp = replaceMethod(os, 'tmpdir', () => invalid);
    try {
      const scratch = makePrivateScratch(checkout);
      assert.equal(path.dirname(scratch), home);
      assert.equal(fs.statSync(scratch).mode & 0o777, 0o700);
    } finally {
      restoreTemp();
    }
  }
  assert.deepEqual(fs.readdirSync(checkout), []);
});
