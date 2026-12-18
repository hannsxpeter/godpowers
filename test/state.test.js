const test = require('node:test');
const assert = require('node:assert/strict');

const stateStore = require('../lib/state');
const templates = require('../lib/templates');
const { tempDir, write, read, stateText } = require('./helpers');

const messages = diags => diags.map(d => `${d.severity}: ${d.message}`).join('\n');

test('parses sections, goal, next, and risk lines', () => {
  const text = templates.stateTemplate({
    project: 'demo',
    goal: 'Ship a demo.',
    verify: 'npm test',
    now: ['Building auth.'],
    next: ['Finish slice 2.'],
    risks: ['- [ ] critical: SQL injection in /search', '- [x] high: no rate limit (fixed)', '- [ ] Medium: weak default config']
  });
  const state = stateStore.parse(text);
  assert.equal(state.data.project, 'demo');
  assert.equal(state.goal, 'Ship a demo.');
  assert.equal(state.now, '- Building auth.');
  assert.equal(state.next, '- Finish slice 2.');
  assert.deepEqual(state.risks.map(r => [r.open, r.severity, r.text]), [
    [true, 'critical', 'SQL injection in /search'],
    [false, 'high', 'no rate limit (fixed)'],
    [true, 'medium', 'weak default config']
  ]);
  assert.equal(stateStore.openRisks(state).length, 2);
  assert.equal(stateStore.openRisks(state, 'critical').length, 1);
  assert.deepEqual(stateStore.validate(state), []);
});

test('flags malformed risk lines with their line numbers', () => {
  const text = templates.stateTemplate({ project: 'demo', goal: 'x', verify: 'npm test', risks: ['- sql injection somewhere', '- none'] });
  const state = stateStore.parse(text);
  const errors = stateStore.validate(state).filter(d => d.severity === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /risk lines must look like/);
  assert.equal(text.split('\n')[errors[0].line - 1], '- sql injection somewhere');
});

test('validates required frontmatter and warns on gaps', () => {
  assert.match(messages(stateStore.validate(stateStore.parse('# no frontmatter'))), /needs frontmatter/);
  const bad = stateStore.parse('---\ngodpowers: 6\nstage: shipping\ngate: maybe\nextra: 1\n---\n# x\n');
  const text = messages(stateStore.validate(bad));
  assert.match(text, /error: frontmatter "godpowers" must be 7/);
  assert.match(text, /error: frontmatter "project" is required/);
  assert.match(text, /error: frontmatter "stage" must be one of/);
  assert.match(text, /error: frontmatter "gate" must be on or off/);
  assert.match(text, /warning: frontmatter "verify" is empty/);
  assert.match(text, /warning: unknown frontmatter key "extra"/);
  assert.match(text, /warning: missing "## Goal" section/);
  assert.match(text, /warning: missing "## Next" section/);
  const placeholder = stateStore.parse(templates.stateTemplate({ project: 'p', verify: 'x' }));
  assert.match(messages(stateStore.validate(placeholder)), /warning: Goal is not set/);
  const nested = stateStore.parse('---\ngodpowers: 7\nproject: p\nstage: plan\nverify: x\nstages:\n  plan: done\n---\n## Goal\ng\n## Next\nn\n');
  assert.match(messages(stateStore.validate(nested)), /error: unsupported frontmatter line/);
});

test('setFields updates frontmatter, keeps the body, and rejects bad stages', () => {
  const root = tempDir();
  write(root, '.godpowers/STATE.md', templates.stateTemplate({ project: 'demo', goal: 'Keep me.', verify: 'npm test', date: '2020-01-01' }));
  const data = stateStore.setFields(root, { stage: 'review' });
  assert.equal(data.stage, 'review');
  assert.notEqual(data.updated, '2020-01-01');
  const after = stateStore.read(root);
  assert.equal(after.data.stage, 'review');
  assert.equal(after.goal, 'Keep me.');
  assert.throws(() => stateStore.setFields(root, { stage: 'launch' }), /stage must be one of/);
  write(root, '.godpowers/STATE.md', '# no frontmatter\n');
  assert.throws(() => stateStore.setFields(root, { stage: 'plan' }), /no frontmatter/);
  assert.match(read(root, '.godpowers/STATE.md'), /no frontmatter/);
});

test('read returns null without STATE.md', () => {
  assert.equal(stateStore.read(tempDir()), null);
});

test('accepts fast, docs, and risk keys and warns about an empty fast command', () => {
  const ok = stateStore.parse(stateText({ fast: 'eslint {files}', docs: '*.md, docs/**', risk: 'db/**' }));
  const text = messages(stateStore.validate(ok));
  assert.doesNotMatch(text, /unknown frontmatter key/);
  assert.doesNotMatch(text, /"fast"/);
  const empty = stateStore.parse(stateText({ fast: '' }));
  assert.match(messages(stateStore.validate(empty)), /warning: frontmatter "fast" is empty/);
});

test('outcome fields are optional, allowlisted, and advisory in state validation', () => {
  const withFields = fields => stateStore.parse(stateText().replace('\nupdated:', `\n${fields}\nupdated:`));
  for (const status of ['ready', 'blocked', 'waiting-user', 'complete', 'unknown']) {
    const state = withFields(`outcome: ${status}\nreason: Need a decision.`);
    assert.equal(state.data.outcome, status);
    assert.equal(state.data.reason, 'Need a decision.');
    assert.deepEqual(stateStore.validate(state), []);
  }
  assert.deepEqual(stateStore.validate(withFields('outcome: waiting-user')), []);
  for (const [fields, warning] of [
    ['outcome: waiting', /"outcome" must be one of/],
    ['outcome: true', /"outcome" must be one of/],
    ['reason: Missing outcome.', /"reason" requires "outcome"/],
    ['outcome: blocked\nreason: null', /"reason" must be a nonblank string/],
    ['outcome: blocked\nreason: "  "', /"reason" must be a nonblank string/],
    ['outcome: blocked\nreason: 123', /"reason" must be a nonblank string/]
  ]) {
    const diagnostics = stateStore.validate(withFields(fields));
    assert.equal(diagnostics.length, 1, fields);
    assert.equal(diagnostics[0].severity, 'warning', fields);
    assert.match(diagnostics[0].message, warning, fields);
  }
});

test('docs and risk globs that would match nearly every path are errors', () => {
  for (const glob of ['*', '**', '**/*', '*.*', '*/', './**', '?', '**/**']) {
    for (const key of ['docs', 'risk']) {
      const text = messages(stateStore.validate(stateStore.parse(stateText({ [key]: glob }))));
      assert.match(text, new RegExp(`error: frontmatter "${key}" has a glob that would match nearly every path \\(`), `${key}: ${glob}`);
      assert.match(text, /It is ignored/);
    }
  }
  const several = messages(stateStore.validate(stateStore.parse(stateText({ docs: 'README.md, **, *.*' }))));
  assert.match(several, /error: frontmatter "docs" has globs that .* \(\*\*, \*\.\*\)/);
  for (const glob of ['none', 'docs/**', '*.md', 'a*', 'src/*/x', '*.txt', '*auth*']) {
    assert.doesNotMatch(messages(stateStore.validate(stateStore.parse(stateText({ docs: glob, risk: glob })))), /nearly every path/, glob);
  }
});

test('docs and risk globs that cannot be used are errors that say what happens', () => {
  const tooMany = 'src/a**b**c**d**e**f**g**h.js';
  const tooLong = `${'a'.repeat(513)}/**`;
  const docs = messages(stateStore.validate(stateStore.parse(stateText({ docs: `README.md, ${tooMany}` }))));
  assert.match(docs, /error: frontmatter "docs" has a glob that cannot be used \(src\/a\*\*b/);
  assert.match(docs, /It is ignored/);
  const risk = messages(stateStore.validate(stateStore.parse(stateText({ risk: tooMany }))));
  assert.match(risk, /error: frontmatter "risk" has a glob that cannot be used/);
  assert.match(risk, /risk tier stays high/);
  assert.match(messages(stateStore.validate(stateStore.parse(stateText({ risk: tooLong })))), /frontmatter "risk" has a glob that cannot be used \(a{20}/);
  assert.doesNotMatch(messages(stateStore.validate(stateStore.parse(stateText({ docs: 'a**b.js', risk: 'db/**' })))), /cannot be used/);
});
