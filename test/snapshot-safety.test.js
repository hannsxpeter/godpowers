const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');
const hooks = require('../lib/hooks');
const lint = require('../lib/lint');
const privateTemp = require('../lib/private-temp');
const status = require('../lib/status');
const { git, gitRepo, isolateHookFiles, tempDir, v7Repo, write } = require('./helpers');

function fixture(t, create = gitRepo) {
  const root = create();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function logHelper(t, root, name, method, setting = `filter.${name}.${method}`) {
  const scratch = fixture(t, tempDir);
  const marker = path.join(scratch, 'called');
  const script = write(scratch, 'filter.cjs', `
    const fs = require('node:fs');
    fs.writeFileSync(${JSON.stringify(marker)}, 'called');
    if (${method === 'clean'}) process.stdin.pipe(process.stdout);
  `);
  git(root, 'config', setting, `"${process.execPath}" "${script}"`);
  return marker;
}

for (const method of ['clean', 'process']) {
  test(`Git reads keep built-in conversions without running a ${method} helper`, t => {
    const root = fixture(t);
    const rel = 'src/app.js';
    const odd = 'src/tab\t.js';
    write(root, '.gitattributes', '*.js text eol=crlf filter=custom.driver\n');
    git(root, 'add', '.gitattributes');
    git(root, 'commit', '-qm', 'attributes');
    write(root, rel, 'edited\r\n');
    write(root, odd, 'edited\r\n');
    const expectedHash = git(root, 'hash-object', '--', rel);
    const marker = logHelper(t, root, 'custom.driver', method);
    git(root, 'config', 'filter.custom.driver.required', 'true');

    for (const [name, read, expected] of [
      ['snapshot', () => gitTools.snapshot(root)?.files[rel], expectedHash],
      ['hashPaths', () => gitTools.hashPaths(root, [rel, odd]), { [rel]: expectedHash, [odd]: expectedHash }],
      ['workingChanges', () => gitTools.workingChanges(root), [rel, odd]],
      ['changedSince', () => gitTools.changedSince(root, 'HEAD'), [rel, odd]],
      ['removedLines', () => gitTools.removedLines(root, rel), ['module.exports = 1;']],
      ['diffStat', () => gitTools.diffStat(root, 'HEAD'), { files: 2, added: 2, removed: 1 }],
      ['diffSince', () => gitTools.diffSince(root, 'HEAD').files.map(file => file.path), [rel]]
    ]) {
      fs.rmSync(marker, { force: true });
      assert.deepEqual(read(), expected, name);
      assert.equal(fs.existsSync(marker), false, `${name} executed the helper`);
    }
  });
}

test('working-tree Git reads keep external diff and textconv helpers disabled', t => {
  const root = fixture(t);
  const rel = 'src/app.js';
  write(root, '.gitattributes', '*.js diff=custom.driver\n');
  write(root, rel, 'edited\n');
  const external = logHelper(t, root, 'custom.driver', 'diff', 'diff.custom.driver.command');
  const textconv = logHelper(t, root, 'custom.driver', 'textconv', 'diff.custom.driver.textconv');
  assert.deepEqual(gitTools.changedSince(root, 'HEAD'), ['.gitattributes', rel]);
  assert.deepEqual(gitTools.removedLines(root, rel), ['module.exports = 1;']);
  assert.deepEqual(gitTools.diffSince(root, 'HEAD').files.map(file => file.path), [rel]);
  assert.equal(fs.existsSync(external), false);
  assert.equal(fs.existsSync(textconv), false);
});

test('tracked submodules are compared with their own safe working-tree snapshot', t => {
  const root = fixture(t);
  const child = path.join(root, 'child');
  fs.renameSync(fixture(t), child);
  write(child, '.gitattributes', '*.js text filter=nested.driver\n');
  git(child, 'add', '.gitattributes');
  git(child, 'commit', '-qm', 'attributes');
  git(root, 'add', 'child');
  git(root, 'commit', '-qm', 'track child');
  assert.equal(gitTools.snapshot(root).fingerprint, gitTools.headTree(root));
  const marker = logHelper(t, child, 'nested.driver', 'clean');

  write(child, 'src/app.js', 'changed once\r\n');
  const first = gitTools.snapshot(root);
  assert.match(first.files.child, /^dir:[0-9a-f]{64}$/);
  assert.deepEqual(gitTools.changedSince(root, 'HEAD'), ['child']);
  write(child, 'src/app.js', 'changed twice\r\n');
  assert.notEqual(gitTools.snapshot(root).files.child, first.files.child);
  assert.equal(fs.existsSync(marker), false);
});

test('isolated Git reads retain repository excludes, configured and XDG ignores, and autocrlf', t => {
  const scratch = fixture(t, tempDir);
  for (const [key, value] of Object.entries({ XDG_CONFIG_HOME: scratch, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const root = fixture(t);
  write(root, '.git/info/exclude', 'info-ignored\n');
  const excludesFile = write(scratch, 'excludes', 'configured-ignored\n');
  write(scratch, 'git/ignore', 'xdg-ignored\n');
  for (const file of ['info-ignored', 'configured-ignored', 'xdg-ignored']) write(root, file, 'ignored');
  git(root, 'config', 'core.excludesFile', excludesFile);
  git(root, 'config', 'core.autocrlf', 'true');
  write(root, 'visible.txt', 'visible\r\n');
  const hash = git(root, 'hash-object', '--', 'visible.txt');
  assert.notEqual(hash, git(root, 'hash-object', '--no-filters', '--', 'visible.txt'));
  assert.deepEqual(gitTools.snapshot(root).files, {
    'src/app.js': git(root, 'rev-parse', 'HEAD:src/app.js'), 'visible.txt': hash,
    'xdg-ignored': git(root, 'hash-object', '--', 'xdg-ignored')
  });
  assert.deepEqual(gitTools.workingChanges(root), ['visible.txt', 'xdg-ignored']);
  git(root, 'config', '--unset', 'core.excludesFile');
  assert.deepEqual(gitTools.snapshot(root).files, {
    'src/app.js': git(root, 'rev-parse', 'HEAD:src/app.js'), 'visible.txt': hash,
    'configured-ignored': git(root, 'hash-object', '--', 'configured-ignored')
  });
  assert.deepEqual(gitTools.workingChanges(root), ['configured-ignored', 'visible.txt']);
  process.env.GIT_CONFIG_GLOBAL = path.join(scratch, 'global.gitconfig');
  git(root, 'config', '--global', 'core.excludesFile', excludesFile);
  assert.deepEqual(gitTools.snapshot(root).files, {
    'src/app.js': git(root, 'rev-parse', 'HEAD:src/app.js'), 'visible.txt': hash,
    'xdg-ignored': git(root, 'hash-object', '--', 'xdg-ignored')
  });
  assert.deepEqual(gitTools.workingChanges(root), ['visible.txt', 'xdg-ignored']);
});

test('linked worktrees preserve the shared index and Git attributes when fingerprinting', t => {
  const root = fixture(t);
  const linked = path.join(fixture(t, tempDir), 'linked');
  git(root, 'worktree', 'add', '-q', '--detach', linked);
  git(linked, 'update-index', '--split-index');
  assert.equal(gitTools.snapshot(linked).fingerprint, gitTools.headTree(root));
  const attributes = git(linked, 'rev-parse', '--path-format=absolute', '--git-path', 'info/attributes');
  write(path.dirname(attributes), path.basename(attributes), '*.js text eol=crlf\n');
  const rel = 'src/"quoted".js';
  write(linked, rel, 'first\r\nsecond\r\n');
  const hash = git(linked, 'hash-object', '--', rel);
  assert.equal(gitTools.snapshot(linked).files[rel], hash);
  const index = git(linked, 'rev-parse', '--path-format=absolute', '--git-path', 'index');
  const shared = git(linked, 'rev-parse', '--path-format=absolute', '--shared-index-path');
  const stale = write(path.dirname(shared), `sharedindex.${'0'.repeat(40)}`, 'unused old index');
  const touched = path.join(linked, 'src/app.js');
  fs.utimesSync(touched, 1000, 1000);
  fs.utimesSync(shared, 1000, 1000);
  const metadata = file => {
    const { ino, mode, mtimeNs, ctimeNs } = fs.statSync(file, { bigint: true });
    return { ino, mode, mtimeNs, ctimeNs, bytes: fs.readFileSync(file) };
  };
  const before = [index, shared, attributes].map(metadata);
  const open = t.mock.method(fs, 'openSync');
  for (const [read, expected] of [
    [() => gitTools.changedSince(linked, 'HEAD'), [rel]],
    [() => gitTools.diffSince(linked, 'HEAD').files, []],
    [() => gitTools.workingChanges(linked), [rel]],
    [() => gitTools.snapshot(linked).files[rel], hash]
  ]) {
    assert.deepEqual(read(), expected);
    assert.deepEqual([index, shared, attributes].map(metadata), before);
  }
  assert.equal(open.mock.calls.some(call => call.arguments[0] === stale), false, 'unused indexes are never opened');
  assert.deepEqual(gitTools.workingChanges(root), []);
  fs.rmSync(shared);
  assert.equal(gitTools.snapshot(linked), null, 'the referenced shared index is required');
});

test('isolated reads locate a SHA-256 shared index behind version 4 entries', t => {
  const root = fixture(t, tempDir);
  const init = spawnSync('git', ['init', '-q', '--object-format=sha256'], { cwd: root, timeout: 5000 });
  if (init.status !== 0 && !init.error) return t.skip('git without SHA-256 support');
  assert.equal(init.status, 0, String(init.error));
  git(root, 'config', 'index.version', '4');
  write(root, 'sub/a.js', 'one\n');
  write(root, 'sub/b.js', 'two\n');
  git(root, 'add', '-A');
  git(root, 'update-index', '--split-index');
  write(root, 'sub/a.js', 'staged edit\n');
  git(root, 'add', 'sub/a.js');
  const shared = git(root, 'rev-parse', '--path-format=absolute', '--shared-index-path');
  assert.match(shared, /sharedindex\.[a-f0-9]{64}$/);
  const index = fs.readFileSync(path.join(root, '.git', 'index'));
  assert.equal(index.readUInt32BE(4), 4);
  assert.ok(index.readUInt32BE(8) > 0);
  const stale = write(path.dirname(shared), `sharedindex.${'0'.repeat(64)}`, 'unused old index');
  const expected = Object.fromEntries(['sub/a.js', 'sub/b.js'].map(file => [file, git(root, 'hash-object', '--', file)]));
  const open = t.mock.method(fs, 'openSync');
  assert.deepEqual(gitTools.snapshot(root).files, expected);
  assert.equal(open.mock.calls.some(call => call.arguments[0] === stale), false);
});

test('resume checks current evidence with one working-tree snapshot and retains the original baseline', async t => {
  isolateHookFiles(t);
  const root = fixture(t, v7Repo);
  await evidence.verify(root, 'node -e "process.exit(0)"');
  const lintProject = t.mock.method(lint, 'lintProject', lint.lintProject);
  const expected = status.brief(status.collect(root));
  assert.equal(lintProject.mock.callCount(), 1);
  const snapshot = gitTools.snapshot;
  const fingerprint = gitTools.treeFingerprint;
  const snapshots = t.mock.method(gitTools, 'snapshot', snapshot);
  const fingerprints = t.mock.method(gitTools, 'treeFingerprint', fingerprint);
  const input = { cwd: root, session_id: 'snapshot-reuse', source: 'startup' };
  assert.match(expected, /checks passing on current code/);
  assert.equal(hooks.sessionStart(input).text, expected);
  assert.equal(lintProject.mock.callCount(), 1);
  const saved = hooks.readSession(root, input.session_id);
  assert.equal(snapshots.mock.callCount() + fingerprints.mock.callCount(), 1);
  write(root, 'src/app.js', 'edited');
  snapshots.mock.resetCalls();
  fingerprints.mock.resetCalls();
  assert.match(hooks.sessionStart({ ...input, source: 'resume' }).text, /checks none on current code/);
  assert.equal(snapshots.mock.callCount() + fingerprints.mock.callCount(), 1);
  assert.deepEqual(hooks.readSession(root, input.session_id), saved);
});

test('startup reports unknown evidence when isolated Git storage is unavailable', async t => {
  isolateHookFiles(t);
  const root = fixture(t, v7Repo);
  await evidence.verify(root, 'node -e "process.exit(0)"');
  t.mock.method(privateTemp, 'makePrivateScratch', () => { throw new Error('private scratch unavailable'); });
  const input = { cwd: root, session_id: 'snapshot-unavailable', source: 'startup' };
  assert.match(hooks.sessionStart(input).text, /checks unknown \(could not fingerprint current code\)/);
  assert.equal(hooks.readSession(root, input.session_id).baseline, null);
});

test('snapshot refuses non-regular Git metadata before opening it', t => {
  const root = fixture(t);
  const attributes = path.join(root, '.git', 'info', 'attributes');
  fs.mkdirSync(attributes);
  const open = t.mock.method(fs, 'openSync');
  assert.equal(gitTools.snapshot(root), null);
  assert.equal(open.mock.calls.some(call => call.arguments[0] === attributes), false);
});
