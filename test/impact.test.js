const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gitTools = require('../lib/git');
const { gitRepo, run, tempDir, v7Repo, write } = require('./helpers');

function project(t, create = gitRepo) {
  const root = create();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

const plan = { requirements: [
  { id: 'R1', files: ['src/app.js'], tests: ['test/app.test.js'], docs: ['doc/app.md'], decisions: ['csv-escaping'] },
  { id: 'R2', files: ['src/import.js'], tests: ['test/import.test.js'], docs: ['doc/import.md'], decisions: ['csv-escaping'] },
  { id: 'R3', files: ['src/new.js'], tests: [], docs: [], decisions: [] }
] };
const memory = { decisions: [{ id: 'csv-escaping', paths: { 'src/export.js': 'a'.repeat(40) } }] };

test('impact traces direct and shared-decision links, and reconciles actual added paths', t => {
  const impact = require('../lib/impact');
  const root = project(t);
  const base = gitTools.baseFor(root, 'HEAD');
  write(root, 'src/app.js', 'changed');
  write(root, 'src/new.js', 'new file');
  write(root, 'extra.txt', 'unplanned, unlinked');
  const snapshot = gitTools.snapshot(root);
  const proposedPaths = ['src/app.js', 'src/export.js', 'planned future.js'];
  const result = impact.collect({ root, base, snapshot, proposedPaths, plan, memory });
  const [app, exporter, future] = result.proposed;
  assert.equal(app.hash, snapshot.files['src/app.js']);
  assert.equal(app.change, 'proposed');
  assert.deepEqual(app.direct, [{
    requirement: 'R1', via: ['files'], decisions: ['csv-escaping'], tests: ['test/app.test.js'], docs: ['doc/app.md']
  }]);
  assert.deepEqual(app.possible, [{
    requirement: 'R2', via: ['csv-escaping'], decisions: ['csv-escaping'], tests: ['test/import.test.js'], docs: ['doc/import.md']
  }]);
  assert.deepEqual(exporter.decisions, ['csv-escaping']);
  assert.deepEqual(exporter.possible.map(({ requirement, via }) => ({ requirement, via })), [
    { requirement: 'R1', via: ['csv-escaping'] }, { requirement: 'R2', via: ['csv-escaping'] }
  ]);
  assert.deepEqual(future, { path: 'planned future.js', change: 'proposed', hash: null, direct: [], possible: [], decisions: [] });
  assert.deepEqual(result.actual.map(({ path, change }) => ({ path, change })), [
    { path: 'extra.txt', change: 'added' }, { path: 'src/app.js', change: 'modified' }, { path: 'src/new.js', change: 'added' }
  ]);
  assert.deepEqual(result.actual[2].direct[0], { requirement: 'R3', via: ['files'], decisions: [], tests: [], docs: [] });
  assert.deepEqual(result.diagnostics, []);
  const formatted = impact.formatImpact(result);
  assert.match(formatted, /Proposed impact[\s\S]+R2.*csv-escaping/);
  assert.match(formatted, /Actual impact[\s\S]+extra.txt.*unlinked/);
  assert.match(formatted, /test\/app\.test\.js/);
});

test('handoff treats bracketed route paths and their anchors literally', async t => {
  const root = project(t, v7Repo);
  const route = 'app/[slug]/page.tsx';
  const decoy = 'app/s/page.tsx';
  write(root, route, 'route');
  write(root, decoy, 'other route');
  const hash = gitTools.snapshot(root).files[route];
  const decision = { id: 'routes', scope: 'routing', disposition: 'accepted', reason: 'Use the slug segment', paths: { [route]: hash } };
  write(root, '.godpowers/DECISIONS.md', [
    '## 2026-12-19: Route by slug', '```godpowers-decision', JSON.stringify(decision), '```', ''
  ].join('\n'));
  write(root, '.godpowers/PLAN.md', [
    '## Goal', 'Route by slug', '## Requirements', '- R1: Route by slug. Done when: The page resolves.',
    '## Slices', '- [ ] 1. Add the route', '## Links', '```json', JSON.stringify({ R1: { files: [route] } }), '```', ''
  ].join('\n'));

  const handoff = await run(['status', '--handoff', '--base', 'HEAD', '--proposed-path', route, '--json', '--project', root]);
  assert.equal(handoff.code, 0, handoff.err);
  const { impact, memory } = JSON.parse(handoff.out);
  const expected = {
    path: route, change: 'proposed', hash, decisions: ['routes'], possible: [],
    direct: [{ requirement: 'R1', via: ['files'], decisions: [], tests: [], docs: [] }]
  };
  assert.deepEqual(impact.proposed, [expected]);
  assert.deepEqual(impact.actual.find(entry => entry.path === route), { ...expected, change: 'added' });
  assert.deepEqual(impact.actual.find(entry => entry.path === decoy)?.direct, []);
  assert.deepEqual(impact.diagnostics, []);
  assert.deepEqual(memory.decisions.map(({ id, status, paths }) => ({ id, status, paths })), [
    { id: 'routes', status: 'current', paths: { [route]: hash } }
  ]);
});

test('impact keeps both sides of an ambiguous move and hides unsafe real names', t => {
  const impact = require('../lib/impact');
  const root = project(t);
  const base = gitTools.baseFor(root, 'HEAD');
  const oldFile = path.join(root, 'src/app.js');
  fs.copyFileSync(oldFile, path.join(root, 'src/possible1.js'));
  fs.copyFileSync(oldFile, path.join(root, 'src/possible2.js'));
  fs.unlinkSync(oldFile);
  if (process.platform !== 'win32') write(root, 'src/unsafe\nname.js', 'untrusted');
  const result = impact.collect({ root, base, snapshot: gitTools.snapshot(root), plan, memory });
  assert.deepEqual(result.actual.map(({ path, change }) => ({ path, change })), [
    { path: 'src/app.js', change: 'deleted' },
    { path: 'src/possible1.js', change: 'added' },
    { path: 'src/possible2.js', change: 'added' }
  ]);
  assert.equal(result.actual[0].direct[0].requirement, 'R1');
  assert.ok(result.diagnostics.includes('uncertain-renames'));
  if (process.platform !== 'win32') assert.ok(result.diagnostics.includes('unsafe-actual-path'));
  assert.doesNotMatch(JSON.stringify(result), /unsafe\\nname/);
  assert.match(impact.formatImpact(result), /renames/i);
});

test('impact distinguishes unknown and partial comparisons from an empty actual list', t => {
  const impact = require('../lib/impact');
  const root = project(t);
  const base = gitTools.baseFor(root, 'HEAD');
  const snapshot = gitTools.snapshot(root);
  const absent = impact.collect({ root, snapshot, base: null, proposedPaths: ['src/app.js'] });
  assert.equal(absent.actual, null);
  assert.deepEqual(absent.diagnostics, ['plan-unavailable', 'base-unavailable']);
  assert.match(impact.formatImpact(absent), /Actual impact.*unavailable/);
  const clean = impact.collect({ root, snapshot, base, plan });
  assert.deepEqual(clean.actual, []);
  write(root, 'extra.txt', 'new');
  const partial = impact.collect({ root, snapshot: null, base, plan });
  assert.equal(partial.actual[0].change, 'unknown');
  assert.deepEqual(partial.diagnostics, ['comparison-incomplete']);
  const gone = impact.collect({ root, snapshot, base: { sha: 'f'.repeat(base.sha.length) }, plan });
  assert.equal(gone.actual, null);
  assert.deepEqual(gone.diagnostics, ['comparison-unreadable']);
});

test('proposed paths are bounded project literals and never follow directory links', t => {
  const impact = require('../lib/impact');
  const root = project(t, tempDir);
  const invalid = ['/x', 'C:x', '..', 'x/../y', 'x//y', 'x/./y', 'x\\y', 'x\u202ey', 'x*', 'x?', 'app/../[slug]', 'con.txt', '.git/config', '', true, 'x'.repeat(513)];
  for (const rel of invalid) assert.throws(() => impact.validateProposedPaths(root, [rel]), /--proposed-path/);
  assert.throws(() => impact.validateProposedPaths(root, Array(41).fill('src/f.js')), /40/);
  assert.deepEqual(impact.validateProposedPaths(root, ['new folder/file', 'new folder/file', '-leading']), ['new folder/file', '-leading']);
  fs.mkdirSync(path.join(root, 'new folder'));
  assert.throws(() => impact.validateProposedPaths(root, ['new folder']), /--proposed-path/, 'existing directories are not proposed files');
  if (process.platform !== 'win32') {
    const other = project(t, tempDir);
    write(other, 'private.txt', 'privacy');
    fs.symlinkSync(other, path.join(root, 'link'), 'dir');
    assert.throws(() => impact.validateProposedPaths(root, ['link/private.txt', 'link/new.txt']), /--proposed-path/);
  }
});
