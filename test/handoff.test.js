const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');
const { git, read, run, stateText, tempDir, v7Repo, write, allowSlowSpawns, agentFlags } = require('./helpers');

test.beforeEach(allowSlowSpawns);

const LEDGER = '.godpowers/evidence.jsonl';
const STATE = '.godpowers/STATE.md';
const NEXT_WARNING = 'The saved STATE.md predates HEAD. Check current code and evidence before following the recorded Next.';

function fixture(t, root) {
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

async function handoff(root, json = true) {
  const result = await run(['status', '--handoff', ...(json ? ['--json'] : [])], {
    cwd: root,
    env: { GODPOWERS_GATE: '' }
  });
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, '');
  assert.ok(!result.out.includes(root), 'the handoff does not expose the project root');
  return json ? JSON.parse(result.out) : result.out;
}

async function record(root, ...args) {
  const result = await run(args, { cwd: root });
  assert.equal(result.code, 0, result.err || result.out);
}

test('handoff compares project contents to HEAD and leaves the checkout untouched', async t => {
  const root = fixture(t, v7Repo({
    now: ['Updating the demo.'],
    next: ['Old proposed step.'],
    risks: ['- [ ] high: Verify the API.', '- [x] critical: Resolved.']
  }));
  write(root, 'gone.txt', 'gone');
  write(root, 'restored.txt', 'original');
  write(root, '.gitignore', 'ignored.txt\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'add comparison fixtures');
  git(root, 'switch', '-qc', 'handoff-fixture');
  write(root, 'restored.txt', 'new index content');
  write(root, 'src/app.js', 'the staged change');
  git(root, 'add', 'restored.txt', 'src/app.js');
  write(root, 'restored.txt', 'original');
  write(root, 'src/app.js', 'the unstaged change');
  fs.rmSync(`${root}/gone.txt`);
  write(root, 'new file.txt', 'untracked');
  write(root, 'ignored.txt', 'ignored');
  write(root, '.godpowers/notes.txt', 'outside the project fingerprint');
  write(root, 'AGENTS.md', 'npx -y godpowers@7 status\n');
  const ledger = read(root, LEDGER);
  const state = read(root, STATE);
  const before = git(root, 'status', '--porcelain=v1');
  const snapshots = t.mock.method(gitTools, 'snapshot');

  const info = await handoff(root);
  assert.equal(snapshots.mock.callCount(), 1);
  assert.equal(info.layout, 'v7');
  assert.equal(info.project, 'demo');
  assert.equal(info.stage, 'build');
  assert.equal(info.goal, 'Ship a demo.');
  assert.equal(info.now, 'Updating the demo.');
  assert.equal(info.recordedNext, 'Old proposed step.');
  assert.deepEqual(info.risks, { critical: 0, high: 1, medium: 0, low: 0 });
  assert.match(info.warnings.join(' '), /package moved/);
  assert.ok(info.warnings.includes(NEXT_WARNING), 'working code edits do not hide an older saved note');
  assert.deepEqual(info.git, {
    state: 'branch',
    branch: 'handoff-fixture',
    head: git(root, 'rev-parse', 'HEAD'),
    changes: { total: 4, paths: ['AGENTS.md', 'gone.txt', 'new file.txt', 'src/app.js'] }
  });
  const display = await handoff(root, false);
  assert.match(display, /Recorded Next \(context only\): Old proposed step\./);
  assert.match(display, /Current code evidence: check none, review none, harden none/);
  assert.equal(read(root, LEDGER), ledger);
  assert.equal(read(root, STATE), state);
  assert.equal(git(root, 'status', '--porcelain=v1'), before);
  assert.equal(fs.existsSync(`${root}/${LEDGER}.lock`), false);
});

test('handoff shows only bounded printable paths, with the full change count', async t => {
  const root = fixture(t, v7Repo());
  const odd = '00\n\u001b\u0085new.txt';
  const long = `01-${'a'.repeat(200)}`;
  write(root, odd, 'odd');
  write(root, long, 'long');
  for (let i = 10; i < 25; i += 1) write(root, `${i}.txt`, 'new');
  const { git: { changes } } = await handoff(root);
  assert.equal(changes.total, 17);
  assert.equal(changes.paths.length, 12);
  assert.equal(changes.paths[0], '00\\u000a\\u001b\\u0085new.txt');
  assert.ok(changes.paths[1].length < long.length, 'long path is bounded');
  const display = await handoff(root, false);
  assert.ok(!/[\u001b\u0085]/.test(display));
  assert.ok(display.includes(changes.paths[0]));
  assert.match(display, /17 changed paths/);
  assert.match(display, /5 more/);
});

test('handoff compares with the reported commit when HEAD advances during collection', async t => {
  const root = fixture(t, v7Repo());
  write(root, 'staged.txt', 'another worker is about to commit this');
  git(root, 'add', 'staged.txt');
  const resolveHead = gitTools.headCommit;
  const before = resolveHead(root);
  t.mock.method(gitTools, 'headCommit', project => {
    const head = resolveHead(project);
    git(project, 'commit', '-qm', 'concurrent commit');
    return head;
  });

  const { git: checkout, warnings } = await handoff(root);
  assert.notEqual(resolveHead(root), before);
  assert.equal(checkout.head, before);
  assert.deepEqual(checkout.changes, { total: 1, paths: ['staged.txt'] });
  assert.ok(!warnings.includes(NEXT_WARNING), 'the reported commit updated the saved note');
});

test('status and handoff warn when a newer commit leaves the saved Next unchanged', async t => {
  const checkout = fixture(t, v7Repo());
  const root = `${checkout}/nested`;
  const saved = stateText({ next: ['Add comma escaping.'] });
  write(root, STATE, saved);
  git(checkout, 'add', '--', 'nested');
  git(checkout, 'commit', '-qm', 'save the plan for a nested project');
  const fresh = await handoff(root);
  assert.equal(fresh.recordedNext, 'Add comma escaping.');
  assert.ok(!fresh.warnings.includes(NEXT_WARNING));

  write(root, 'export.js', 'function escapeComma() {}\n');
  git(checkout, 'add', '--', 'nested/export.js');
  git(checkout, 'commit', '-qm', 'private commit subject');
  const plain = await run(['status'], { cwd: root });
  assert.equal(plain.code, 0, plain.err);
  assert.ok(plain.out.includes(NEXT_WARNING));
  assert.match(plain.out, /^Recorded Next \(context only\): Add comma escaping\.$/m);
  assert.ok(!plain.out.includes('private commit subject'));
  const json = await run(['status', '--json'], { cwd: root });
  assert.equal(json.code, 0, json.err);
  assert.ok(JSON.parse(json.out).warnings.includes(NEXT_WARNING));
  assert.ok((await handoff(root)).warnings.includes(NEXT_WARNING));
  assert.ok((await handoff(root, false)).includes(NEXT_WARNING));
  assert.equal(read(root, STATE), saved);

  const edited = stateText({ next: ['Cover quotes in CSV.'] });
  write(root, STATE, edited);
  const local = await handoff(root);
  assert.equal(local.recordedNext, 'Cover quotes in CSV.');
  assert.ok(!local.warnings.includes(NEXT_WARNING));
});

test('handoff withholds the stale note warning when a comparison would exceed the blob limit', async t => {
  const root = fixture(t, v7Repo());
  write(root, STATE, stateText({ next: ['Review the export.'] }) + '\n' + 'a'.repeat(64 * 1024));
  git(root, 'commit', '-qam', 'save a large note');
  git(root, 'commit', '--allow-empty', '-qm', 'move past the note');
  const large = await handoff(root);
  assert.equal(large.recordedNext, 'Review the export.');
  assert.ok(!large.warnings.includes(NEXT_WARNING));
  assert.equal(large.outcome.status, 'unknown');
  assert.match(large.outcome.reason, /could not be matched to HEAD/);
});

test('handoff distinguishes detached, unborn, no Git, and unavailable path maps', async t => {
  const root = fixture(t, v7Repo());
  git(root, 'switch', '-q', '--detach');
  const head = git(root, 'rev-parse', 'HEAD');
  assert.deepEqual((await handoff(root)).git, {
    state: 'detached', branch: null, head, changes: { total: 0, paths: [] }
  });
  t.mock.method(gitTools, 'headSnapshot', () => ({ fingerprint: 'known', files: null }));
  const unknownPaths = await handoff(root);
  assert.equal(unknownPaths.git.changes, null);
  assert.equal(unknownPaths.outcome.status, 'unknown');
  assert.match(unknownPaths.outcome.reason, /comparison against HEAD is unavailable/);
  assert.match(await handoff(root, false), /Working changes: unknown/);

  const empty = fixture(t, tempDir());
  write(empty, STATE, stateText());
  write(empty, 'new.txt', 'untracked');
  const noGit = await handoff(empty);
  assert.deepEqual(noGit.git, { state: 'none', branch: null, head: null, changes: null });
  assert.deepEqual(noGit.evidence.current, { check: 'unknown', review: 'unknown', harden: 'unknown', ship: 'unknown' });
  assert.ok(!noGit.warnings.includes(NEXT_WARNING));
  const plain = await run(['status'], { cwd: empty });
  assert.equal(plain.code, 0, plain.err);
  assert.match(plain.out, /^Recorded Next \(context only\): Run \/god with the goal/m);
  assert.ok(!plain.out.includes(NEXT_WARNING));
  git(empty, 'init', '-q', '-b', 'first-branch');
  assert.deepEqual((await handoff(empty)).git, {
    state: 'unborn', branch: 'first-branch', head: null, changes: { total: 1, paths: ['new.txt'] }
  });
});

test('handoff keeps current evidence separate from earlier trees and withholds it on ledger errors', async t => {
  const verify = 'node -e "console.log(\'private check output\')"';
  const root = fixture(t, v7Repo({ verify }));
  await record(root, 'verify', verify);
  await record(root, 'record', 'review', '--pass', '--summary', 'private review notes', '--expect-tree', gitTools.treeFingerprint(root),
    ...agentFlags('review'));
  await record(root, 'record', 'harden', '--fail', '--summary', 'private harden notes');
  await record(root, 'record', 'ship', '--pass', '--summary', 'private ship notes');
  const display = await handoff(root, false);
  assert.match(display, /Current code evidence: check pass, review pass, harden fail, ship pass/);
  const current = await handoff(root);
  assert.deepEqual(current.evidence.current, { check: 'pass', review: 'pass', harden: 'fail', ship: 'pass' });
  assert.equal(current.outcome.status, 'blocked');
  assert.match(current.outcome.reason, /Security hardening failed/);
  assert.doesNotMatch(display + JSON.stringify(current), /private check output|private review notes|private harden notes|private ship notes|lastCheck/);
  write(root, 'src/app.js', 'new source content');
  const stale = await handoff(root);
  assert.deepEqual(stale.evidence.current, { check: 'none', review: 'none', harden: 'none', ship: 'none' });
  assert.deepEqual(stale.evidence.otherTrees, { check: 1, review: 1, harden: 1, ship: 1 });
  assert.match(await handoff(root, false), /Other code evidence records: check 1, review 1, harden 1, ship 1/);
  await record(root, 'verify', '--waive', 'private waiver notes');
  assert.equal((await handoff(root)).evidence.current.check, 'waived');
  await record(root, 'record', 'ship', '--pass', '--summary', 'private ship notes');
  fs.appendFileSync(`${root}/${LEDGER}`, 'not JSON\n');
  const corrupt = await handoff(root);
  assert.deepEqual(corrupt.evidence.current, { check: 'unknown', review: 'unknown', harden: 'unknown', ship: 'unknown' });
  assert.deepEqual(corrupt.evidence.ledger, { errors: 1, warnings: 0 });
  assert.equal(corrupt.evidence.otherTrees, null);
  assert.match(await handoff(root, false), /Ledger: 1 integrity error/);
});

test('handoff shows the default gate and an explicit gate setting in STATE.md', async t => {
  const root = fixture(t, v7Repo());
  assert.equal((await handoff(root)).gate, 'on');
  assert.match(await handoff(root, false), /^Gate: on$/m);
  write(root, STATE, read(root, STATE).replace('\nupdated:', '\ngate: off\nupdated:'));
  const disabled = await handoff(root);
  assert.equal(disabled.gate, 'off');
  assert.match(await handoff(root, false), /^Gate: off$/m);
  git(root, 'commit', '-qm', 'save disabled gate', '--', STATE);
  await verifyDemo(root);
  assert.equal((await handoff(root)).outcome.status, 'unknown');
  assert.match((await handoff(root)).outcome.reason, /workflow gate is disabled/);
});

test('handoff shows failed review rounds and warns at the review limit', async t => {
  const root = fixture(t, v7Repo());
  const warning = /3 failed review rounds since the last pass: stop and rethink the approach/;
  assert.doesNotMatch(await handoff(root, false), /^Rounds:/m);
  for (let round = 1; round <= 3; round++) {
    await record(root, 'record', 'review', '--fail', '--summary', `failure in round ${round}`);
    const display = await handoff(root, false);
    assert.match(display, new RegExp(`^Rounds:\\s+${round} failed review round`, 'm'));
    if (round < 3) assert.doesNotMatch(display, warning);
    else assert.match(display, warning);
  }
  const info = await handoff(root);
  assert.equal(info.failedReviewRounds, 3);
  assert.match(info.warnings.join('\n'), warning);
  assert.equal(info.outcome.status, 'blocked');
  assert.match(info.outcome.reason, /review round limit/);
  fs.appendFileSync(`${root}/${LEDGER}`, 'not JSON\n');
  const corrupt = await handoff(root);
  assert.equal(corrupt.failedReviewRounds, null);
  assert.doesNotMatch(corrupt.warnings.join('\n'), warning);
  assert.doesNotMatch(await handoff(root, false), /^Rounds:|stop and rethink the approach/m);
});

test('handoff preserves the uninitialized and legacy layout hints', async t => {
  const root = fixture(t, tempDir());
  assert.deepEqual(await handoff(root), { layout: 'none' });
  assert.match(await handoff(root, false), /No Godpowers project here/);
  write(root, '.godpowers/state.json', '{}');
  assert.deepEqual(await handoff(root), { layout: 'v6' });
  assert.match(await handoff(root, false), /Godpowers 6 layout/);
});

test('handoff keeps a failed declared check visible after a different command passes', async t => {
  const verified = 'node -e "process.exit(1)"';
  const root = fixture(t, v7Repo({ verify: verified }));
  const failed = await run(['verify', verified], { cwd: root });
  assert.equal(failed.code, 1);
  await record(root, 'verify', 'node -e "process.exit(0)"');
  const failure = await handoff(root);
  assert.equal(failure.evidence.current.check, 'fail');
  assert.equal(failure.outcome.status, 'blocked');
  assert.match(failure.outcome.reason, /declared check failed/);
  write(root, 'src/app.js', 'new source content');
  const moved = await handoff(root);
  assert.equal(moved.evidence.current.check, 'none');
  assert.equal(moved.evidence.otherTrees.check, 1);
});

test('handoff does not claim a pass from a check that changed the code it ran on', async t => {
  const verify = 'node -e "require(\'fs\').writeFileSync(\'src/app.js\', \'changed\')"';
  const root = fixture(t, v7Repo({ verify }));
  await record(root, 'verify', verify);
  assert.equal(read(root, 'src/app.js'), 'changed');
  write(root, 'src/app.js', 'module.exports = 1;\n');
  const info = await handoff(root);
  assert.equal(info.evidence.current.check, 'unknown');
  assert.match(info.warnings.join(' '), /changed while the recorded check ran/);
  assert.equal(info.outcome.status, 'unknown');
  assert.match(info.outcome.reason, /changed while/);
});

function saveOutcome(root, fields, { commit = true } = {}) {
  write(root, STATE, read(root, STATE).replace('\nupdated:', `\n${fields}\nupdated:`));
  if (commit) git(root, 'commit', '-qm', 'save advisory status', '--', STATE);
}

const verifyDemo = root => record(root, 'verify', 'node -e "process.exit(0)"');

test('a security pass without current review blocks even a recorded complete handoff', async t => {
  const root = fixture(t, v7Repo({ stage: 'done' }));
  saveOutcome(root, 'outcome: complete\nreason: Finished the audit.');
  await verifyDemo(root);
  const tree = gitTools.treeFingerprint(root);
  const passing = ['--pass', '--summary', 'checked', '--expect-tree', tree];
  await record(root, 'record', 'harden', ...passing, ...agentFlags('harden'));
  const result = await handoff(root);
  assert.equal(result.outcome.status, 'blocked');
  assert.match(result.outcome.nextAction, /\/god-review/);
  assert.match(await handoff(root, false), /Outcome: blocked.*review/);
  await record(root, 'record', 'review', ...passing, ...agentFlags('review'));
  assert.equal((await handoff(root)).outcome.status, 'complete');
});

test('completion uses the release tier and accepts an explicit comparison base', async t => {
  const root = fixture(t, v7Repo());
  git(root, 'tag', 'v1.0');
  write(root, 'src/security/profile.js', 'module.exports = 1;');
  write(root, STATE, stateText({ stage: 'done' }));
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'finish a security change');
  await verifyDemo(root);
  assert.match((await handoff(root)).outcome.nextAction, /\/god-review/);
  const compare = async ref => run(['status', '--handoff', '--json', '--base', ref], { cwd: root });
  assert.equal(JSON.parse((await compare('HEAD')).out).outcome.status, 'complete');
  assert.equal((await compare('missing-base')).code, 2);
  const passing = ['--pass', '--summary', 'checked', '--expect-tree', gitTools.treeFingerprint(root)];
  await record(root, 'record', 'review', ...passing, ...agentFlags('review'));
  assert.match((await handoff(root)).outcome.nextAction, /\/god-harden/);
  await record(root, 'record', 'harden', ...passing, ...agentFlags('harden'));
  assert.equal((await handoff(root)).outcome.status, 'complete');
});

test('a ship-stage handoff needs both passes for high-risk code', async t => {
  const root = fixture(t, v7Repo({ stage: 'ship' }));
  await verifyDemo(root);
  const passing = ['--pass', '--summary', 'checked', '--expect-tree', gitTools.treeFingerprint(root)];
  assert.match((await handoff(root)).outcome.nextAction, /\/god-review/);
  await record(root, 'record', 'review', ...passing, ...agentFlags('review'));
  assert.match((await handoff(root)).outcome.nextAction, /\/god-harden/);
  await record(root, 'record', 'harden', ...passing, ...agentFlags('harden'));
  assert.equal((await handoff(root)).outcome.status, 'ready');
});

test('a normal-risk handoff completes after independent review alone', async t => {
  const root = fixture(t, v7Repo());
  git(root, 'tag', 'v1.0');
  write(root, 'src/app.js', 'module.exports = 2;');
  write(root, STATE, stateText({ stage: 'done' }));
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'finish a normal change');
  await verifyDemo(root);
  assert.match((await handoff(root)).outcome.nextAction, /\/god-review/);
  await record(root, 'record', 'review', '--pass', '--summary', 'checked',
    '--expect-tree', gitTools.treeFingerprint(root), ...agentFlags('review'));
  const info = await handoff(root);
  assert.equal(info.evidence.current.harden, 'none');
  assert.equal(info.outcome.status, 'complete');
  await record(root, 'gate', 'ship');
});

test('without a base a finished task needs both passes just like the ship gate', async t => {
  const root = fixture(t, v7Repo({ stage: 'done' }));
  await verifyDemo(root);
  assert.equal((await handoff(root)).outcome.status, 'blocked');
  const passing = ['--pass', '--summary', 'checked', '--expect-tree', gitTools.treeFingerprint(root)];
  await record(root, 'record', 'review', ...passing, ...agentFlags('review'));
  assert.match((await handoff(root)).outcome.nextAction, /\/god-harden/);
  await record(root, 'record', 'harden', ...passing, ...agentFlags('harden'));
  assert.equal((await handoff(root)).outcome.status, 'complete');
});

test('handoff keeps a positive outcome when a root or its parent has no prior state', async t => {
  const root = fixture(t, v7Repo());
  await verifyDemo(root);
  assert.equal((await handoff(root)).outcome.status, 'ready', 'STATE.md was introduced at HEAD');

  const first = git(root, 'commit-tree', 'HEAD^{tree}', '-m', 'first commit with state');
  git(root, 'update-ref', 'HEAD', first);
  assert.equal((await handoff(root)).outcome.status, 'ready', 'HEAD has no parent');
});

test('handoff withholds a positive outcome when the previous state cannot be read', async t => {
  const root = fixture(t, v7Repo({ stage: 'done' }));
  await verifyDemo(root);
  git(root, 'commit', '--allow-empty', '-qm', 'leave saved state unchanged');
  const childProcess = require('node:child_process');
  const spawn = childProcess.spawnSync;
  let failure;
  const calls = t.mock.method(childProcess, 'spawnSync', (command, args, options) => {
    const readsParent = command === 'git' && args.includes('cat-file') && args.some(arg => arg.endsWith(`^:./${STATE}`));
    return readsParent ? failure : spawn(command, args, options);
  });

  for (failure of [
    { status: null, error: new Error('ETIMEDOUT') },
    { status: 128, stderr: Buffer.from('could not read object') }
  ]) {
    const info = await handoff(root);
    assert.equal(info.evidence.current.check, 'pass');
    assert.equal(info.outcome.status, 'unknown');
    assert.match(info.outcome.reason, /previous commit/);
    assert.ok(calls.mock.calls.some(call => call.result === failure), 'the parent read was forced to fail');
  }
});

test('handoff at a shallow boundary withholds completion and preserves a recorded wait', async t => {
  const source = fixture(t, v7Repo({ stage: 'done' }));
  const clones = fixture(t, tempDir());
  const shallow = `${clones}/neutral`;
  git(clones, 'clone', '-q', '--depth=1', '--no-local', '--', source, shallow);
  assert.equal(git(shallow, 'rev-parse', '--is-shallow-repository'), 'true');
  await verifyDemo(shallow);
  const neutral = await handoff(shallow);
  assert.equal(neutral.evidence.current.check, 'pass');
  assert.deepEqual(neutral.git.changes, { total: 0, paths: [] });
  assert.deepEqual(neutral.outcome, {
    status: 'unknown',
    reason: 'Could not verify STATE.md at the previous commit.',
    nextAction: 'Compare the latest request with the current project before resuming.',
    source: 'derived'
  });

  saveOutcome(source, 'outcome: waiting-user\nreason: Choose a launch date.');
  const waiting = `${clones}/waiting`;
  git(clones, 'clone', '-q', '--depth=1', '--no-local', '--', source, waiting);
  assert.equal(git(waiting, 'rev-parse', '--is-shallow-repository'), 'true');
  await verifyDemo(waiting);
  const recorded = await handoff(waiting);
  assert.equal(recorded.evidence.current.check, 'pass');
  assert.deepEqual(recorded.outcome, {
    status: 'waiting-user',
    reason: 'Choose a launch date.',
    nextAction: 'Confirm which decision is pending and ask the user for it.',
    source: 'recorded'
  });
});

test('handoff keeps a ledger chain warning visible without blocking a current pass', async t => {
  const root = fixture(t, v7Repo());
  git(root, 'tag', 'v1.0');
  await record(root, 'verify', '--waive', 'first ledger record');
  await verifyDemo(root);
  const [, retained] = read(root, LEDGER).trimEnd().split('\n');
  write(root, LEDGER, `${retained}\n`);

  const ready = await handoff(root);
  assert.deepEqual(ready.evidence.ledger, { errors: 0, warnings: 1 });
  assert.equal(ready.evidence.current.check, 'pass');
  assert.equal(ready.outcome.status, 'ready');
  assert.match(await handoff(root, false), /Ledger: 0 integrity error\(s\), 1 warning\(s\)/);

  write(root, STATE, read(root, STATE).replace('stage: build', 'stage: done'));
  git(root, 'commit', '-qm', 'mark the recorded task done', '--', STATE);
  const complete = await handoff(root);
  assert.deepEqual(complete.evidence.ledger, { errors: 0, warnings: 1 });
  assert.equal(complete.outcome.status, 'complete');
});

test('handoff derives ready and complete for the recorded task from current evidence', async t => {
  const root = fixture(t, v7Repo());
  git(root, 'tag', 'v1.0');
  assert.deepEqual((await handoff(root)).outcome, {
    status: 'unknown',
    reason: 'No declared check passed on the current code.',
    nextAction: 'Inspect the declared check and confirm current verification.',
    source: 'derived'
  });
  await verifyDemo(root);
  assert.deepEqual((await handoff(root)).outcome, {
    status: 'ready',
    reason: 'The declared check passed on the current code.',
    nextAction: 'Compare the latest request with the current project before resuming.',
    source: 'derived'
  });
  assert.match(await handoff(root, false), /^Outcome: ready \(derived\)\. The declared check passed on the current code\.$/m);
  assert.match(await handoff(root, false), /^Suggested next action: Compare the latest request with the current project before resuming\.$/m);
  write(root, STATE, read(root, STATE).replace('stage: build', 'stage: done'));
  assert.equal((await handoff(root)).outcome.status, 'unknown');
  git(root, 'commit', '-qm', 'mark the recorded task done', '--', STATE);
  const complete = await handoff(root);
  assert.deepEqual(complete.outcome, {
    status: 'complete',
    reason: 'The saved stage is done and the declared check passed on the current code.',
    nextAction: 'Confirm the completed task against the latest request.',
    source: 'derived'
  });
  assert.deepEqual(complete.evidence.current, { check: 'pass', review: 'none', harden: 'none', ship: 'none' });
  const plain = await run(['status', '--json'], { cwd: root });
  assert.equal(plain.code, 0, plain.err);
  assert.equal(Object.hasOwn(JSON.parse(plain.out), 'outcome'), false);
});

test('handoff reports a saved user decision with a safe bounded reason and a separate action', async t => {
  const root = fixture(t, v7Repo({ next: ['Deploy immediately.'] }));
  const unsafe = 'Choose a roll\u001b\u0085\u202eout date. token=supersecret ' + 'a'.repeat(200);
  saveOutcome(root, `outcome: waiting-user\nreason: ${unsafe}`, { commit: false });
  const info = await handoff(root);
  assert.deepEqual(info.outcome, {
    status: 'waiting-user',
    reason: `Choose a rollout date. token=[redacted] ${'a'.repeat(117)}...`,
    nextAction: 'Confirm which decision is pending and ask the user for it.',
    source: 'recorded'
  });
  assert.equal(info.recordedNext, 'Deploy immediately.');
  const display = await handoff(root, false);
  assert.doesNotMatch(display, /supersecret|[\u001b\u0085\u2028\u202e]/u);
  assert.match(display, /^Suggested next action: Confirm which decision is pending and ask the user for it\.$/m);
  assert.match(display, /^Recorded Next \(context only\): Deploy immediately\.$/m);
  write(root, STATE, read(root, STATE).replace('token=', '\u2028token='));
  const malformed = await handoff(root);
  assert.equal(malformed.outcome.status, 'unknown');
  assert.match(malformed.outcome.reason, /lint found errors/);
  assert.doesNotMatch(JSON.stringify(malformed), /supersecret|\u2028/u);
});

test('handoff honors restrictive notes and requires evidence for positive recorded outcomes', async t => {
  const root = fixture(t, v7Repo({ stage: 'done' }));
  git(root, 'tag', 'v1.0');
  const original = read(root, STATE);
  const replaceOutcome = (status, reason) => {
    write(root, STATE, original);
    saveOutcome(root, `outcome: ${status}${reason ? `\nreason: ${reason}` : ''}`);
  };

  replaceOutcome('complete', 'Checks finished.');
  assert.equal((await handoff(root)).outcome.status, 'unknown');
  await verifyDemo(root);
  assert.deepEqual((await handoff(root)).outcome, {
    status: 'complete',
    reason: 'Checks finished.',
    nextAction: 'Confirm the completed task against the latest request.',
    source: 'recorded'
  });
  replaceOutcome('ready');
  const conflict = await handoff(root);
  assert.equal(conflict.outcome.status, 'unknown');
  assert.match(conflict.outcome.reason, /conflicts with the saved stage/);
  replaceOutcome('blocked', 'The vendor sandbox is down.');
  assert.deepEqual((await handoff(root)).outcome, {
    status: 'blocked',
    reason: 'The vendor sandbox is down.',
    nextAction: 'Confirm what is blocking progress before resuming.',
    source: 'recorded'
  });
  replaceOutcome('unknown');
  assert.deepEqual((await handoff(root)).outcome, {
    status: 'unknown',
    reason: 'The saved outcome is unknown.',
    nextAction: 'Compare the latest request with the current project before resuming.',
    source: 'recorded'
  });
  replaceOutcome('waiting', 'Unrecognized outcome.');
  const invalid = await handoff(root);
  assert.equal(invalid.outcome.status, 'unknown');
  assert.equal(invalid.outcome.source, 'derived');
  assert.match(invalid.outcome.reason, /invalid outcome fields/);
  assert.doesNotMatch(JSON.stringify(invalid), /Unrecognized outcome/);
});

test('handoff withholds a positive outcome when evidence is stale, unavailable, or contradicted', async t => {
  const root = fixture(t, v7Repo());
  saveOutcome(root, 'outcome: ready\nreason: The patch is ready.');
  await verifyDemo(root);
  assert.equal((await handoff(root)).outcome.source, 'recorded');

  write(root, 'src/app.js', 'edited');
  await verifyDemo(root);
  const dirty = await handoff(root);
  assert.equal(dirty.evidence.current.check, 'pass');
  assert.equal(dirty.outcome.status, 'unknown');
  assert.match(dirty.outcome.reason, /differs from HEAD/);
  git(root, 'commit', '-qam', 'change code without refreshing the note');
  const stale = await handoff(root);
  assert.ok(stale.warnings.includes(NEXT_WARNING));
  assert.equal(stale.evidence.current.check, 'pass');
  assert.equal(stale.outcome.status, 'unknown');
  assert.match(stale.outcome.reason, /predates HEAD/);
  assert.equal(stale.outcome.source, 'derived');

  evidence.attest(root, 'review', { pass: false, summary: 'Private review finding.' });
  const failure = await handoff(root);
  assert.equal(failure.outcome.status, 'blocked');
  assert.match(failure.outcome.reason, /Review failed/);
  assert.doesNotMatch(JSON.stringify(failure), /Private review finding/);

  fs.appendFileSync(`${root}/${LEDGER}`, 'not JSON\n');
  const corrupt = await handoff(root);
  assert.equal(corrupt.outcome.status, 'unknown');
  assert.match(corrupt.outcome.reason, /ledger has integrity errors/);
});

test('handoff withholds positive outcomes for a waiver, critical risk, no check, and no Git', async t => {
  const root = fixture(t, v7Repo());
  saveOutcome(root, 'outcome: ready');
  await record(root, 'verify', '--waive', 'manual result only');
  const waived = await handoff(root);
  assert.equal(waived.outcome.status, 'unknown');
  assert.match(waived.outcome.reason, /waived/);

  write(root, STATE, read(root, STATE).replace('- none', '- [ ] critical: Private risk details.'));
  const critical = await handoff(root);
  assert.equal(critical.outcome.status, 'blocked');
  assert.match(critical.outcome.reason, /critical risk/);
  assert.doesNotMatch(JSON.stringify(critical), /Private risk details/);

  const noCheck = fixture(t, v7Repo({ verify: 'none' }));
  await verifyDemo(noCheck);
  assert.equal((await handoff(noCheck)).outcome.status, 'unknown');
  assert.match((await handoff(noCheck)).outcome.reason, /declares no automated check/);

  const noGit = fixture(t, tempDir());
  write(noGit, STATE, stateText());
  saveOutcome(noGit, 'outcome: complete', { commit: false });
  const unavailable = await handoff(noGit);
  assert.equal(unavailable.outcome.status, 'unknown');
  assert.match(unavailable.outcome.reason, /Git work tree/);
});
