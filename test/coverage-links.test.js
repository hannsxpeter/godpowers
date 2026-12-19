const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');
const { lintProject } = require('../lib/lint');
const { planTemplate } = require('../lib/templates');
const { agentFlags, run, v7Repo, tempDir, write } = require('./helpers');

const PLAN = '.godpowers/PLAN.md';
const COMMA = 'test/commas.test.js';
const QUOTE = 'test/quoted fields.test.js';
const check = file => 'node --test "' + file + '"';
const testBody = 'require("node:test")("export field", () => require("node:assert/strict").equal(1, 1));\n';

function fixture(t) {
  const context = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (context !== undefined) process.env.NODE_TEST_CONTEXT = context; });
  const root = v7Repo({ verify: check(COMMA) });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, COMMA, testBody);
  write(root, QUOTE, testBody);
  return root;
}

const links = {
  R1: { slices: [1], files: ['src/app.js'], tests: [COMMA], docs: ['docs/export.md'], decisions: ['csv-escaping'] },
  R2: { tests: [QUOTE], slices: [2] }
};

function planText(value = links) {
  return '#' + ' Plan\n\n## Goal\nExport CSV.\n\n## Requirements\n' +
    '- R1: Encode commas. Done when: fields with commas are preserved.\n' +
    '- R2. Encode quotes. Done when: quoted delimiters are preserved.\n- R3: Legacy requirement.\n' +
    '\n## Slices\n- [x] 1. (behavior) Commas\n- [ ] 2. (behavior) Quotes\n' +
    '\n## Links\n```json\n' + JSON.stringify(value, null, 2) + '\n```\n';
}

const load = () => require('../lib/coverage-links');
const tokens = root => load().readPlan(root).requirements.map(row => row.token);

function rows(root, options = {}) {
  const { fingerprint: tree, files } = gitTools.snapshot(root);
  const { records } = evidence.readAll(root);
  return load().coverage(load().readPlan(root), { tree, files, records, ...options }).requirements;
}

async function verify(root, args) {
  return run(['verify', '--json', '--timeout', '5', ...args], { cwd: root });
}

test('plan links normalize set order and retain old and unlinked requirements', t => {
  const root = fixture(t);
  const absent = load().readPlan(root);
  assert.equal(absent.available, false);
  assert.match(load().formatCoverage(load().coverage(absent)), /coverage unavailable/i);
  assert.match(planTemplate(), /## Links[\s\S]+```json/);
  write(root, PLAN, planText({ ...links, R1: { ...links.R1, slices: [2, 1], tests: [COMMA, QUOTE] } }));
  const first = load().readPlan(root);
  assert.equal(first.available, true);
  assert.deepEqual(first.requirements.map(({ id, slices, tests }) => ({ id, slices, tests })), [
    { id: 'R1', slices: [1, 2], tests: [COMMA, QUOTE] },
    { id: 'R2', slices: [2], tests: [QUOTE] },
    { id: 'R3', slices: [], tests: [] }
  ]);
  assert.match(first.requirements[0].token, /^R1@[0-9a-f]{64}$/);
  write(root, PLAN, planText({ R2: links.R2, R1: { ...links.R1, tests: [QUOTE, COMMA], slices: [1, 2] } })
    .replace('- [ ] 2.', '- [x] 2.'));
  assert.equal(tokens(root)[0], first.requirements[0].token);
  assert.equal(rows(root)[0].implemented.status, 'reported');
});

test('LF and CRLF plans give the same links, progress, and lint results', t => {
  const root = fixture(t);
  const lf = planText().replace('fields with commas are preserved.', 'fields with commas\n  are preserved.');
  write(root, PLAN, lf);
  const first = load().readPlan(root);
  const lint = lintProject(root);
  assert.deepEqual(first.requirements.map(row => row.id), ['R1', 'R2', 'R3']);
  assert.equal(first.requirements[0].text, 'Encode commas. Done when: fields with commas are preserved.');
  assert.match(first.requirements[0].token, /^R1@[0-9a-f]{64}$/);
  assert.deepEqual([...first.slices], [[1, true], [2, false]]);
  assert.equal(lint.errors, 0);

  const crlf = lf.replaceAll('\n', '\r\n');
  write(root, PLAN, crlf);
  const second = load().readPlan(root);
  assert.deepEqual(second.requirements, first.requirements);
  assert.deepEqual(second.slices, first.slices);
  assert.deepEqual(lintProject(root), lint);

  write(root, PLAN, crlf.replace('are preserved.', 'are escaped.'));
  const changed = tokens(root);
  assert.notEqual(changed[0], first.requirements[0].token);
  assert.equal(changed[1], first.requirements[1].token);
});

test('lint reports scoped diagnostics and withholds invalid tokens', t => {
  const root = fixture(t);
  write(root, PLAN, planText({
    R1: { files: ['../escape', 'C:/escape'], slices: [99], extra: ['oops'] },
    R2: { slices: [2] },
    R9: { tests: ['bad'] }
  }).replace('- R3:', '- R2:'));
  const plan = load().readPlan(root);
  assert.deepEqual(plan.requirements.map(row => [row.id, row.token]), [['R1', null], ['R2', null]]);
  const diagnoses = lintProject(root, { plan }).diagnostics.filter(row => row.file === PLAN).map(row => row.message);
  for (const expected of [/unknown.*slice/i, /project-relative/i, /duplicate.*R2/i, /unknown.*R9/i, /unknown field/i]) {
    assert.ok(diagnoses.some(message => expected.test(message)), diagnoses.join('\n'));
  }
  write(root, PLAN, planText().replace('```json', '```text'));
  assert.equal(tokens(root)[0], null);
  assert.match(load().readPlan(root).diagnostics[0].message, /JSON/i);
});

const truncatedPlan = '# Plan\n\n## Requirements\n- R1: (requirement). Done when: (observable check).\n';

test('a readable truncated plan reports missing sections and a template placeholder', t => {
  const root = fixture(t);
  write(root, PLAN, truncatedPlan);
  const lint = lintProject(root);
  const planDiagnostics = lint.diagnostics.filter(entry => entry.file === PLAN);
  assert.deepEqual(planDiagnostics.map(({ severity, message }) => [severity, message]), [
    ['error', 'PLAN.md needs a "## Goal" section'],
    ['error', 'PLAN.md needs a "## Slices" section'],
    ['warning', 'PLAN.md still has template placeholders']
  ]);
});

for (const [problem, text, message] of [
  ['oversized', truncatedPlan + '\n'.repeat(128 * 1024), /128 KiB size limit/],
  ['invalid UTF-8', Buffer.concat([Buffer.from(truncatedPlan), Buffer.from([0xff])]), /invalid UTF-8/]
]) {
  test(`a plan with ${problem === 'oversized' ? 'too many bytes' : problem} warns and withholds requirement coverage`, t => {
    const root = fixture(t);
    write(root, PLAN, text);
    const plan = load().readPlan(root);
    assert.equal(plan.available, false);
    assert.deepEqual(plan.requirements, []);
    assert.equal(plan.diagnostics[0].severity, 'warning');
    assert.match(plan.diagnostics[0].message, message);
    const lint = lintProject(root);
    assert.equal(lint.errors, 0);
    const planDiagnostics = lint.diagnostics.filter(entry => entry.file === PLAN);
    assert.deepEqual(planDiagnostics, [{ file: PLAN, ...plan.diagnostics[0] }]);
    assert.match(planDiagnostics[0].message, /Skipping all plan lint and coverage/);
  });
}

test('plan reads reject nonregular and symlinked metadata and escaped links', t => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, PLAN));
  assert.equal(lintProject(root).errors, 1);
  assert.equal(load().readPlan(root).available, false);
  fs.rmdirSync(path.join(root, PLAN));
  if (process.platform === 'win32') return;
  const outside = tempDir();
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const target = write(outside, 'outside.md', planText());
  fs.symlinkSync(target, path.join(root, PLAN));
  assert.equal(lintProject(root).errors, 1);
  assert.equal(load().readPlan(root).available, false);
  fs.unlinkSync(path.join(root, PLAN));
  fs.symlinkSync(outside, path.join(root, 'external'));
  write(root, PLAN, planText({ R1: { files: ['external/outside.md'] } }));
  assert.equal(tokens(root)[0], null);
  assert.match(load().readPlan(root).diagnostics[0].message, /outside/i);
});

test('coverage distinguishes a declared pass, reported progress, exercise, verification and review', async t => {
  const root = fixture(t);
  write(root, PLAN, planText());
  const [comma, quote] = tokens(root);
  const ordinary = await verify(root, [check(COMMA)]);
  assert.equal(ordinary.code, 0, ordinary.err);
  assert.deepEqual(rows(root).map(row => row.verified.status), ['missing', 'missing', 'missing']);
  assert.deepEqual(rows(root).map(row => row.reviewed.status), ['missing', 'missing', 'missing']);
  const reuse = await verify(root, ['--covers', comma, '--claim', 'Preserves commas', check(COMMA)]);
  assert.equal(reuse.code, 0, reuse.err);
  assert.equal(JSON.parse(reuse.out).coverageNeedsRun, true);
  assert.equal(evidence.readAll(root).records.length, 1);
  const covered = await verify(root, ['--force', '--covers', comma, '--covers', quote, '--claim', 'Preserves commas', check(COMMA)]);
  assert.equal(covered.code, 0, covered.err);
  assert.deepEqual(JSON.parse(covered.out).covers, [comma, quote]);
  assert.deepEqual(rows(root).map(row => [row.implemented.status, row.exercised.status, row.verified.status]), [
    ['reported', 'pass', 'pass'], ['pending', 'manual', 'missing'], ['unlinked', 'missing', 'missing']
  ]);
  const quoteRun = await verify(root, ['--covers', quote, 'node', '--test', QUOTE]);
  assert.equal(quoteRun.code, 0, quoteRun.err);
  assert.equal(rows(root)[1].verified.status, 'pass');
  const review = await run(['record', 'review', '--pass', '--summary', 'Quotes checked',
    '--expect-tree', gitTools.treeFingerprint(root), ...agentFlags('review'), '--covers', quote, '--json'], { cwd: root });
  assert.equal(review.code, 0, review.err);
  assert.equal(rows(root)[1].reviewed.recordId, JSON.parse(review.out).id);
  assert.equal(rows(root, { reviewRequired: false })[0].reviewed.status, 'optional');
  assert.equal(rows(root, { ledgerValid: false })[0].verified.status, 'unknown');
  assert.equal(rows(root, { reviewRecord: null })[1].reviewed.status, 'missing');
  assert.match(load().formatCoverage(load().coverage(load().readPlan(root), { tree: gitTools.treeFingerprint(root), records: evidence.readAll(root).records })), /Implemented.*Exercised.*Verified.*Reviewed/);
  write(root, PLAN, planText().replace('quoted delimiters are preserved', 'doubled quotes are decoded'));
  assert.deepEqual(rows(root).map(row => [row.verified.status, row.reviewed.status]), [
    ['pass', 'missing'], ['stale', 'stale'], ['missing', 'missing']
  ]);
  write(root, 'src/app.js', 'module.exports = 2;\n');
  assert.equal(rows(root)[0].verified.status, 'stale');
});

test('bad coverage input never starts the command or appends an attestation', async t => {
  const root = fixture(t);
  write(root, PLAN, planText());
  const [comma] = tokens(root);
  for (const [flags, message] of [
    [['--covers', 'x'], /R1@/],
    [['--covers', 'R9@' + '0'.repeat(64)], /does not match|unknown/i],
    [['--covers', comma, '--covers', comma], /distinct/i],
    [['--covers', comma, '--waive', 'manual'], /waiv/i]
  ]) {
    const result = await verify(root, [...flags, 'node -e "process.exit(29)"']);
    assert.equal(result.code, 2, result.out);
    assert.match(result.err, message);
  }
  for (const kind of ['review', 'harden']) {
    const result = await run(['record', kind, '--fail', '--summary', 'Failed', '--covers', comma], { cwd: root });
    assert.equal(result.code, 2, result.out);
    assert.match(result.err, /passing review|review --pass/i);
  }
  assert.deepEqual(evidence.readAll(root).records, []);
});

test('plan edits made during a check withhold only the affected links', async t => {
  const root = fixture(t);
  write(root, PLAN, planText());
  const [comma, quote] = tokens(root);
  // This checked file edits only project notes and provides a forced interleaving.
  write(root, QUOTE, testBody + 'const fs = require("node:fs");\n' +
    'const file = ".godpowers/PLAN.md";\n' +
    'fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("quoted delimiters are preserved", "quotes are decoded"));\n');
  const result = await verify(root, ['--covers', comma, '--covers', quote, 'node', '--test', COMMA, QUOTE]);
  assert.equal(result.code, 0, result.err);
  const record = JSON.parse(result.out);
  assert.deepEqual(record.covers, [comma], record.tail);
  assert.match(result.err, /R2.*changed/);
  assert.equal(record.changedDuringRun, undefined);
  assert.equal(evidence.statusFor(evidence.readAll(root).records, gitTools.treeFingerprint(root), { command: record.command }).check, 'pass');
  assert.deepEqual(rows(root).map(row => row.verified.status), ['pass', 'missing', 'missing']);
});

test('coverage ignores ineligible ledger evidence and superseded check results', async t => {
  const root = fixture(t);
  write(root, PLAN, planText());
  const [comma] = tokens(root);
  const { fingerprint: tree, files } = gitTools.snapshot(root);
  const command = check(COMMA);
  const pass = evidence.append(root, {
    kind: 'verify', tree, covers: [comma], ok: true, exit: 0, timedOut: false,
    command, cmd: evidence.commandIdentity(command), claim: 'Commas retained'
  });
  const valid = rows(root)[0];
  assert.deepEqual(valid.exercised, { status: 'pass', recordId: pass.id, claim: 'Commas retained' });
  assert.deepEqual(valid.verified, { status: 'pass', recordId: pass.id });
  assert.equal(rows(root, { files: null })[0].verified.status, 'unknown');
  assert.equal(rows(root, { files: {} })[0].verified.status, 'missing');
  for (const changes of [
    { cmd: 'sha256:' + '0'.repeat(64) },
    { changedDuringRun: true },
    { kind: 'review', verdict: 'pass' },
    { covers: 3 },
    { covers: [comma + '\n'] }
  ]) {
    const result = load().coverage(load().readPlan(root), { tree, files, records: [{ ...pass, ...changes }] }).requirements[0];
    assert.notEqual(result.verified.status, 'pass');
    assert.equal(result.reviewed.status, 'missing');
  }
  evidence.append(root, { ...pass, id: 'later-failure', ok: false, exit: 1, covers: undefined });
  assert.deepEqual(rows(root)[0].verified, { status: 'missing' });
  assert.deepEqual(rows(root)[0].exercised, { status: 'missing' });
});

test('quoted and split commands keep coverage-shaped project arguments', t => {
  const root = fixture(t);
  write(root, PLAN, planText());
  const [comma] = tokens(root);
  const { parseArgs, verifyCommand } = require('../lib/cli');
  for (const cmd of [['node script.js'], ['node', 'script.js']]) {
    const parsed = parseArgs(['verify', '--covers', comma, ...cmd, '--covers', 'application-value']);
    assert.equal(verifyCommand(parsed), 'node script.js --covers application-value');
    assert.deepEqual(parsed.opts.covers, [comma]);
  }
});

test('link diagnostics cover malformed, duplicate and unknown metadata', t => {
  const root = fixture(t);
  const { readPlan } = load();
  write(root, PLAN, planText({ R1: { slices: ['1'], decisions: ['wrong space', 'missing'] }, R2: 7, R3: { files: 12 } })
    .replace('- [x] 1. (behavior) Commas', '- [x] 1. (behavior) Commas\n- [ ] 1. (behavior) Duplicate'));
  const parsed = readPlan(root, { decisionIds: new Set(['known']) });
  assert.deepEqual(parsed.requirements.map(row => row.token), [null, null, null]);
  for (const message of [/duplicate slice/, /literal decision IDs/, /unknown decision/, /links must be an object/, /files must be an array/]) {
    assert.ok(parsed.diagnostics.some(row => message.test(row.message)), message.toString());
  }
  write(root, PLAN, planText().replace('```json', '```json\n{ invalid json }\n'));
  assert.match(readPlan(root).diagnostics[0].message, /one fenced JSON object/);
  write(root, PLAN, planText() + '\n## Links\n```json\n{}\n```\n');
  assert.match(readPlan(root).diagnostics[0].message, /duplicate Links/);
  assert.equal(readPlan(root).requirements[0].token, null);
  const repeated = planText().replace('"R2": {', '"R1": {}, "R2": {');
  write(root, PLAN, repeated);
  assert.match(readPlan(root).diagnostics[0].message, /duplicate JSON keys/);
  assert.equal(readPlan(root).requirements[0].token, null);
});

test('legacy Links prose leaves requirements usable while metadata errors still block lint', t => {
  const root = fixture(t);
  const heading = '\n## Links\n';
  const plan = planText().split(heading)[0];
  write(root, PLAN, plan);
  const unlinked = tokens(root);
  assert.match(unlinked[0], /^R1@[0-9a-f]{64}$/);
  for (const body of [
    '',
    'Background references\n\n- [CSV notes](docs/csv.md)',
    '[2026 release notes](docs/releases.md)\n\nSee the handoff for details.',
    '[1] RFC 4180\n[ ] Add a reference',
    '[2026 release notes] See the handoff for details.'
  ]) {
    write(root, PLAN, plan + heading + body + '\n');
    assert.deepEqual(tokens(root), unlinked);
    assert.equal(lintProject(root).errors, 0);
  }
  for (const body of [
    '{"R1":{"slices":[1]}}',
    '[{"slices":[1]}]',
    '[1]',
    '[1, 2] trailing content',
    '["R1"] trailing content',
    '```json\n{ invalid',
    'Legacy notes\n\n~~~text\nReplace the links here\n~~~'
  ]) {
    write(root, PLAN, plan + heading + body + '\n');
    assert.deepEqual(tokens(root), [null, null, null]);
    assert.ok(lintProject(root).diagnostics.some(d => d.severity === 'error' && d.message.includes('fenced JSON object')));
  }
});

test('a structured Links heading cannot supersede legacy prose under Links', t => {
  const root = fixture(t);
  write(root, PLAN, planText().replace('## Links\n', '## Links\n[1] CSV reference\n\n## Links\n'));
  assert.deepEqual(tokens(root), [null, null, null]);
  assert.ok(lintProject(root).diagnostics.some(d => d.severity === 'error' && d.message.includes('duplicate Links section')));
});
