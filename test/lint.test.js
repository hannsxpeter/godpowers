const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const lint = require('../lib/lint');
const templates = require('../lib/templates');
const { tempDir, write, git, stateText, v7Repo } = require('./helpers');

const errorsOf = result => result.diagnostics.filter(d => d.severity === 'error').map(d => d.message);

const GOOD_PLAN = [
  '# Plan',
  '',
  '## Goal',
  'Let editors publish drafts.',
  '',
  '## Requirements',
  '- R1: Publish a draft. Done when: a published draft returns 200 at its URL.',
  '',
  '## Slices',
  '- [x] 1. Publish endpoint: integration test',
  '- [ ] 2. Editor button: browser test',
  ''
].join('\n');

test('a fresh project lints clean', () => {
  const root = v7Repo();
  write(root, '.godpowers/PLAN.md', GOOD_PLAN);
  const result = lint.lintProject(root);
  assert.equal(result.layout, 'v7');
  assert.equal(result.errors, 0);
  assert.equal(result.warnings, 0);
  assert.match(lint.formatLint(result), /0 error\(s\), 0 warning\(s\)/);
});

test('plan structure: missing sections are errors, gaps are warnings', () => {
  const root = v7Repo();
  write(root, '.godpowers/PLAN.md', '# Plan\n\n## Requirements\n- R1: something vague\n');
  let result = lint.lintProject(root);
  assert.deepEqual(errorsOf(result), ['PLAN.md needs a "## Goal" section', 'PLAN.md needs a "## Slices" section']);
  assert.ok(result.diagnostics.some(d => d.message === 'requirement has no "Done when:" check'));
  write(root, '.godpowers/PLAN.md', templates.planTemplate({ goal: 'x' }).replace('- [ ] 1.', '- 1.'));
  result = lint.lintProject(root);
  const warnings = result.diagnostics.filter(d => d.severity === 'warning').map(d => d.message);
  assert.ok(warnings.includes('PLAN.md still has template placeholders'));
  assert.ok(warnings.some(w => w.startsWith('slice should be a checkbox line')));
});

test('decisions: heading format, order, and append-only against HEAD', () => {
  const root = v7Repo();
  const decisions = templates.decisionsTemplate({ entries: [
    { date: '2026-01-02', title: 'Use Postgres', why: 'Relational data' },
    { date: '2026-01-01', title: 'Older entry last', why: 'Out of order' }
  ] });
  write(root, '.godpowers/DECISIONS.md', `${decisions}## Bad heading\n`);
  let result = lint.lintProject(root);
  assert.deepEqual(errorsOf(result), ['decision headings must look like "## YYYY-MM-DD: title"']);
  assert.ok(result.diagnostics.some(d => d.message.startsWith('decisions are out of date order')));
  write(root, '.godpowers/DECISIONS.md', decisions);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'decisions');
  write(root, '.godpowers/DECISIONS.md', `${decisions}## 2026-01-03: Appended\nWhy: fine\n`);
  assert.equal(lint.lintProject(root).errors, 0, 'appending is allowed');
  write(root, '.godpowers/DECISIONS.md', decisions.replace('Relational data', 'Rewritten history'));
  result = lint.lintProject(root);
  assert.match(errorsOf(result)[0], /append-only/);
});

test('state and ledger problems are errors; v6 and missing projects are reported', () => {
  const root = v7Repo();
  write(root, '.godpowers/STATE.md', stateText({ risks: ['- critical sql injection'] }));
  write(root, '.godpowers/evidence.jsonl', '{"broken"\n');
  const result = lint.lintProject(root);
  const errors = errorsOf(result);
  assert.ok(errors.some(e => e.startsWith('risk lines must look like')));
  assert.ok(errors.includes('evidence ledger: not valid JSON'));
  const v6 = tempDir();
  write(v6, '.godpowers/state.json', '{}');
  const legacy = lint.lintProject(v6);
  assert.equal(legacy.layout, 'v6');
  assert.equal(legacy.warnings, 1);
  assert.match(lint.formatLint(lint.lintProject(tempDir())), /No \.godpowers\/ project here/);
});

test('prose notes are advisory and hidden unless asked for', () => {
  const root = v7Repo();
  write(root, '.godpowers/PLAN.md', GOOD_PLAN.replace('Let editors publish drafts.', 'It is important to note that experts agree this is a game-changing solution.'));
  const result = lint.lintProject(root);
  assert.equal(result.errors, 0);
  assert.ok(result.notes >= 2);
  assert.match(lint.formatLint(result), /prose note\(s\) \(--notes to show\)/);
  assert.match(lint.formatLint(result, { showNotes: true }), /note\s+\.godpowers\/PLAN\.md:4\s+filler/);
  assert.ok(fs.existsSync(path.join(root, '.godpowers', 'PLAN.md')));
});

test('the plan template carries a slice kind and still reads as unedited', () => {
  const template = templates.planTemplate({ goal: 'x' });
  assert.ok(template.includes('- [ ] 1. (behavior) (thin end-to-end slice): (how it is verified)'));
  const root = v7Repo();
  write(root, '.godpowers/PLAN.md', template);
  const result = lint.lintProject(root);
  assert.ok(result.diagnostics.some(d => d.message === 'PLAN.md still has template placeholders'));
  assert.equal(result.notes, 0, 'the template itself raises no slice-kind note');
});

const PLACEHOLDER_WARNING = 'PLAN.md still has template placeholders';
const FILLED_REQUIREMENT = '- R1: Publish a draft. Done when: a published draft returns 200 at its URL.';
const warned = root => lint.lintProject(root).diagnostics.some(d => d.message === PLACEHOLDER_WARNING);

test('an unedited slice line raises the placeholder warning even when the requirement is filled in', () => {
  const root = v7Repo();
  const template = templates.planTemplate({ goal: 'Let editors publish drafts.' });
  const withRequirement = template.replace('- R1: (requirement). Done when: (observable check).', FILLED_REQUIREMENT);
  assert.ok(withRequirement.includes(FILLED_REQUIREMENT));
  assert.ok(withRequirement.includes('(thin end-to-end slice)'));
  write(root, '.godpowers/PLAN.md', withRequirement);
  assert.equal(warned(root), true, 'only the 7.1 slice placeholder is left');
  write(root, '.godpowers/PLAN.md', withRequirement.replace('- [ ] 1. (behavior) (thin end-to-end slice): (how it is verified)', '- [ ] 1. (behavior) Publish endpoint: integration test'));
  assert.equal(warned(root), false, 'with the slice filled in too, the warning goes away');
});

test('the 7.0 slice placeholder still raises the warning on older plans', () => {
  const root = v7Repo();
  const older = GOOD_PLAN.replace(/- \[x\] 1\..*\n/, '- [ ] 1. (thin end-to-end slice): (how it is verified)\n');
  assert.ok(older.includes(FILLED_REQUIREMENT));
  write(root, '.godpowers/PLAN.md', older);
  assert.equal(warned(root), true);
  write(root, '.godpowers/PLAN.md', GOOD_PLAN);
  assert.equal(warned(root), false);
});

test('prose notes flag slices without a kind', () => {
  const root = v7Repo();
  write(root, '.godpowers/PLAN.md', GOOD_PLAN);
  const result = lint.lintProject(root);
  const notes = result.diagnostics.filter(d => d.severity === 'note');
  assert.equal(notes.length, 2);
  assert.ok(notes.every(note => note.message.startsWith('slice-kind:')));
  write(root, '.godpowers/PLAN.md', GOOD_PLAN.replace('1. Publish', '1. (behavior) Publish').replace('2. Editor', '2. (refactor) Editor'));
  assert.equal(lint.lintProject(root).notes, 0);
});

test('a changed decision log cannot evade append-only lint by growing, disappearing or becoming a directory', t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = '.godpowers/DECISIONS.md';
  write(root, file, 'Replaced\n' + 'x'.repeat(128 * 1024));
  assert.match(errorsOf(lint.lintProject(root)).join(' '), /append-only/);
  fs.unlinkSync(path.join(root, file));
  assert.match(errorsOf(lint.lintProject(root)).join(' '), /append-only/);
  fs.mkdirSync(path.join(root, file));
  assert.match(errorsOf(lint.lintProject(root)).join(' '), /decisions-unreadable|append-only/);
});

test('a decision log beyond the memory limit can still grow without losing its append-only guard', t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = '.godpowers/DECISIONS.md';
  const log = templates.decisionsTemplate() + 'Reason for this decision.\n'.repeat(6000);
  write(root, file, log);
  const result = lint.lintProject(root);
  assert.deepEqual(errorsOf(result), []);
  assert.ok(result.diagnostics.some(d => d.message === 'decisions-too-large' && d.severity === 'warning'));
  git(root, 'add', file);
  git(root, 'commit', '-q', '-m', 'long history');
  assert.equal(lint.lintProject(root).errors, 0);
  write(root, file, log + '## 2026-12-19: A later decision\n');
  git(root, 'add', file);
  assert.equal(lint.lintProject(root).errors, 0);
  write(root, file, log.replace('Reason', 'Changed'));
  assert.match(errorsOf(lint.lintProject(root)).join(' '), /append-only/);
  write(root, file, '\0' + log);
  assert.match(errorsOf(lint.lintProject(root)).join(' '), /append-only/);
});
