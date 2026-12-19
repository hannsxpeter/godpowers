const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');
const { tempDir, v7Repo, write, read, run } = require('./helpers');

const decisions = '.godpowers/DECISIONS.md';
const makeDecision = (id, fields = {}) => ({ id, scope: 'hooks/cleanup', disposition: 'accepted', reason: 'Reviewed interruption and cleanup', ...fields });
const note = decision => ['## 2026-12-18: Choice', '', '```godpowers-decision', JSON.stringify(decision), '```', ''].join('\n');
const reference = ({ id, digest }) => ({ id, digest });
const reportArgs = ['reviews', '--corrections', '--json'];
function project(t, create = tempDir) {
  const root = create();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
async function report(root) {
  const result = await run([...reportArgs, '--project', root]);
  assert.equal(result.code, 0, result.err);
  return JSON.parse(result.out);
}

test('explicit topics group distinct scoped review sources and retain contrary examples', async t => {
  const root = project(t);
  const rows = [];
  for (const [scope, observation] of [
    ['hooks/cleanup', 'Interrupted hook left a scratch file'],
    ['hooks/cleanup', 'Cancelled process left a temp directory'],
    ['hooks/cleanup', '[contrary] Startup failed before a directory existed'],
    ['hooks', 'Use the same test runner']
  ]) {
    rows.push(evidence.append(root, { kind: 'review', verdict: 'fail', corrections: [{ scope, observation }] }));
  }
  evidence.append(root, { ...rows[0], summary: 'duplicate identity' });
  const output = await report(root);
  const [topic] = output.topics;
  assert.deepEqual(output.corrections, []);
  assert.deepEqual(output.topics, [{
    id: topic.id, scope: 'hooks/cleanup', occurrences: 3, findings: [
      { observation: 'Interrupted hook left a scratch file', contrary: false, sources: [{ ...reference(rows[0]), kind: 'review' }] },
      { observation: 'Cancelled process left a temp directory', contrary: false, sources: [{ ...reference(rows[1]), kind: 'review' }] },
      { observation: 'Startup failed before a directory existed', contrary: true, sources: [{ ...reference(rows[2]), kind: 'review' }] }
    ]
  }]);
  assert.match(topic.id, /^topic-[a-f0-9]{24}$/);
  evidence.append(root, { kind: 'review', verdict: 'fail', corrections: [{ scope: 'hooks', observation: 'Prefer a smaller hook' }] });
  assert.deepEqual((await report(root)).topics, output.topics);
  const human = await run(['reviews', '--corrections', '--project', root]);
  assert.match(human.out, new RegExp(topic.id));
  assert.match(human.out, /Contrary.*Startup failed/);
  assert.match(human.out, new RegExp(rows[2].id));
  assert.equal(fs.existsSync(path.join(root, decisions)), false);
});

test('a rejection stays quiet while all its sources match and returns after new evidence', async t => {
  const root = project(t, v7Repo);
  const add = observation => evidence.append(root, { kind: 'review', verdict: 'fail', corrections: [{ scope: 'hooks/cleanup', observation }] });
  const first = add('Interrupted hook left a scratch file');
  const second = add('Cancelled hook left a directory');
  const { id: suggestion } = (await report(root)).topics[0];
  const snapshot = gitTools.snapshot(root);
  const original = note(makeDecision('no-retry', {
    disposition: 'rejected', suggestion, sources: [reference(first), reference(second)],
    paths: { 'src/app.js': snapshot.files['src/app.js'] }
  }));
  write(root, decisions, original);
  write(root, 'unrelated.js', 'unrelated');
  const quiet = await report(root);
  assert.deepEqual(quiet.topics, []);
  assert.deepEqual(quiet.memory.decisions.map(({ id, status }) => ({ id, status })), [{ id: 'no-retry', status: 'current' }]);
  const fresh = add('A newly interrupted run left a temporary file');
  const next = await report(root);
  assert.equal(next.topics[0].findings[2].sources[0].id, fresh.id);
  assert.deepEqual(next.memory.decisions[0].reasons, ['suggestion-sources-changed']);
  write(root, 'src/app.js', 'changed');
  assert.deepEqual((await report(root)).memory.decisions[0].reasons, ['path-changed', 'suggestion-sources-changed']);
  assert.equal(read(root, decisions), original);
});

test('memory preserves dated decisions with audit references, reconsideration and supersession', t => {
  const memory = require('../lib/project-memory');
  const root = project(t, v7Repo);
  const audit = evidence.append(root, { kind: 'harden', verdict: 'fail' });
  const snapshot = gitTools.snapshot(root);
  const original = [
    makeDecision('old', { sources: [reference(audit)], paths: { 'src/app.js': snapshot.files['src/app.js'] } }),
    makeDecision('deferred', { disposition: 'deferred', revisit: '2026-12-19', supersedes: 'old' }),
    makeDecision('defer-reopened', { disposition: 'reopened', supersedes: 'deferred' }),
    makeDecision('other', { disposition: 'superseded', supersedes: 'old' }),
    makeDecision('future', { disposition: 'deferred', revisit: '2026-12-19' }),
    makeDecision('non-date', { disposition: 'deferred', revisit: '2026-02-30' }),
    makeDecision('duplicate'),
    makeDecision('duplicate'),
    makeDecision('broken', { supersedes: 'missing' }),
    makeDecision('replacement', { scope: 'other' }),
    makeDecision('wrong-scope', { supersedes: 'replacement' }),
    makeDecision('valid-old', { sources: [reference(audit)] }),
    makeDecision('valid-new', { supersedes: 'valid-old' })
  ];
  const save = '## 2026-12-17: A prose only entry\nDecision remains readable.\n' + original.map(note).join('\n');
  write(root, decisions, save);
  const inputs = { root, snapshot, now: new Date('2026-12-19T00:00:00Z') };
  const current = memory.collect({ ...inputs, records: [audit] });
  const byId = Object.fromEntries(current.decisions.map(entry => [entry.id, entry]));
  assert.deepEqual(byId.old.reasons, ['conflicting-successors']);
  assert.deepEqual(byId.old.sources, [{ ...reference(audit), kind: 'harden', status: 'current' }]);
  assert.equal(byId['defer-reopened'].status, 'inspect');
  assert.deepEqual(byId.future.reasons, ['revisit-due']);
  assert.equal(byId['valid-old'].status, 'superseded');
  assert.equal(byId['valid-old'].supersededBy, 'valid-new');
  assert.deepEqual(byId['wrong-scope'].reasons, ['invalid-predecessor']);
  assert.deepEqual(byId.broken.reasons, ['invalid-predecessor']);
  assert.equal(byId.duplicate, undefined);
  assert.equal(byId['non-date'], undefined);
  assert.deepEqual(current.diagnostics.map(item => item.code), ['invalid-decision', 'duplicate-decision']);
  assert.deepEqual(memory.collect({ ...inputs, records: [] }).decisions.find(entry => entry.id === 'old').reasons,
    ['conflicting-successors', 'source-unavailable']);
  const changed = { ...audit, digest: 'sha256:' + 'f'.repeat(64) };
  assert.deepEqual(memory.collect({ ...inputs, records: [changed], snapshot: null }).decisions.find(entry => entry.id === 'old').reasons,
    ['conflicting-successors', 'source-changed', 'path-unavailable']);
  assert.match(memory.formatMemory(current), /old.*conflicting successors/i);
  assert.equal(read(root, decisions), save);
});

test('memory refuses unsafe annotations and oversized or nonregular decision files', t => {
  const memory = require('../lib/project-memory');
  const root = project(t);
  const hash = 'f'.repeat(40);
  const contents = [
    note(makeDecision('escape', { paths: { '../away': hash } })),
    note(makeDecision('display', { reason: 'token=abcdefghijklmnop' })),
    note(makeDecision('controls', { scope: 'look\u202ealike' })),
    note(makeDecision('bogus-hash', { paths: { 'src/app.js': 'unreadable:1:1' } })),
    note(makeDecision('no-anchor', { disposition: 'rejected', suggestion: 'topic-' + 'f'.repeat(24) })),
    '## 2026-12-18: Broken\n```godpowers-decision\n{\n```\n'
  ].join('\n');
  assert.deepEqual(memory.read(root), { decisions: [], diagnostics: [] });
  const target = write(root, decisions, contents);
  const invalid = memory.read(root);
  assert.deepEqual(invalid.decisions, []);
  assert.equal(invalid.diagnostics.length, 6);
  assert.doesNotMatch(JSON.stringify(invalid), /abcdefghijklmnop|look|away/);
  fs.truncateSync(target, 1024 * 1024);
  assert.deepEqual(memory.read(root).diagnostics.map(item => item.code), ['decisions-too-large']);
  fs.unlinkSync(target);
  fs.mkdirSync(target);
  assert.deepEqual(memory.read(root).diagnostics.map(item => item.code), ['decisions-unreadable']);
  if (process.platform !== 'win32') {
    const other = project(t);
    write(other, 'DECISIONS.md', note(makeDecision('private')));
    fs.rmSync(path.dirname(target), { recursive: true });
    fs.symlinkSync(other, path.dirname(target), 'dir');
    assert.deepEqual(memory.read(root).diagnostics.map(item => item.code), ['decisions-unreadable']);
  }
});

test('ambiguous annotations and conflicting live decisions cannot hide a suggestion', async t => {
  const root = project(t);
  const add = observation => evidence.append(root, { kind: 'review', verdict: 'fail', corrections: [{ scope: 'hooks/cleanup', observation }] });
  const sources = [add('Cancelled run leaves a file'), add('Interrupted run leaves a directory')].map(reference);
  const { id: suggestion } = (await report(root)).topics[0];
  const first = note(makeDecision('reject', { disposition: 'rejected', suggestion, sources }));
  const second = note(makeDecision('accept', { disposition: 'accepted', suggestion, sources }));
  write(root, decisions, first + second);
  const conflicts = await report(root);
  assert.equal(conflicts.topics[0].id, suggestion);
  assert.deepEqual(conflicts.memory.decisions.map(({ id, reasons }) => ({ id, reasons })), [
    { id: 'reject', reasons: ['conflicting-decisions'] }, { id: 'accept', reasons: ['conflicting-decisions'] }
  ]);
  write(root, decisions, first + second.slice(second.indexOf('```godpowers-decision')));
  const ambiguous = await report(root);
  assert.equal(ambiguous.topics[0].id, suggestion);
  assert.deepEqual(ambiguous.memory.decisions, []);
  assert.deepEqual(ambiguous.memory.diagnostics.map(item => item.code), ['invalid-decision']);
});

test('the legacy exact-only report keeps its complete output without new annotations', async t => {
  const root = project(t);
  const notes = Array.from({ length: 41 }, (_, index) => ({
    scope: 'hooks', observation: `Observation ${String(index).padStart(2, '0')}`
  }));
  for (const list of [notes.slice(0, 20), notes.slice(20, 40), notes.slice(40)]) {
    for (let i = 0; i < 2; i++) evidence.append(root, { kind: 'review', verdict: 'fail', corrections: list });
  }
  assert.deepEqual(await report(root), { corrections: notes.map(value => ({ ...value, occurrences: 2 })) });
});
