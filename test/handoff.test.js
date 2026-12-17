const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const gitTools = require('../lib/git');
const { git, read, run, stateText, tempDir, v7Repo, write, allowSlowGit } = require('./helpers');

test.beforeEach(allowSlowGit);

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
});

test('handoff distinguishes detached, unborn, no Git, and unavailable path maps', async t => {
  const root = fixture(t, v7Repo());
  git(root, 'switch', '-q', '--detach');
  const head = git(root, 'rev-parse', 'HEAD');
  assert.deepEqual((await handoff(root)).git, {
    state: 'detached', branch: null, head, changes: { total: 0, paths: [] }
  });
  t.mock.method(gitTools, 'headSnapshot', () => ({ fingerprint: 'known', files: null }));
  assert.equal((await handoff(root)).git.changes, null);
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
  await record(root, 'record', 'review', '--pass', '--summary', 'private review notes');
  await record(root, 'record', 'harden', '--fail', '--summary', 'private harden notes');
  await record(root, 'record', 'ship', '--pass', '--summary', 'private ship notes');
  const display = await handoff(root, false);
  assert.match(display, /Current code evidence: check pass, review pass, harden fail, ship pass/);
  const current = await handoff(root);
  assert.deepEqual(current.evidence.current, { check: 'pass', review: 'pass', harden: 'fail', ship: 'pass' });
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
  assert.equal((await handoff(root)).gate, 'off');
  assert.match(await handoff(root, false), /^Gate: off$/m);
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
  assert.equal((await handoff(root)).evidence.current.check, 'fail');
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
});
