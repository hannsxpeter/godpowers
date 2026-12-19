const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { planTemplate, stateTemplate } = require('../lib/templates');

const sourceCli = path.join(__dirname, '../bin/godpowers.js');
const source = 'src/security/profile.js';
const spec = 'test/profile.test.js';
const state = '.godpowers/STATE.md';
const plan = '.godpowers/PLAN.md';
const goal = 'Expose only the public profile name.';
const verify = '"' + process.execPath + '" ' + spec;
const builder = 'openai/gpt-6.2-sol/high';
const reviewer = 'anthropic/claude-opus-5-5/xhigh';

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-agent-handoff-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'project');
  fs.mkdirSync(cwd);
  const env = {
    PATH: process.env.PATH,
    ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec }),
    HOME: home, USERPROFILE: home, TMPDIR: home, TMP: home, TEMP: home,
    GODPOWERS_HOME: path.join(home, 'evidence-key'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'),
    GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.test', GIT_COMMITTER_EMAIL: 'fixture@example.test'
  };
  function run(binary, args, exit = 0) {
    const label = [binary, ...args].join(' ');
    const result = spawnSync(binary, args, { cwd, env, encoding: 'utf8', timeout: 30_000 });
    if (result.error) throw new Error(label, { cause: result.error });
    assert.equal(result.status, exit, [label, result.stdout, result.stderr].join('\n'));
    return exit === 0 ? result.stdout : result.stdout + result.stderr;
  }
  const git = (...args) => run('git', args);
  const node = (...args) => run(process.execPath, args);
  const cli = (host, args, exit) => run(process.execPath, [
    path.join(home, '.' + host, 'godpowers/bin/godpowers.js'), ...args
  ], exit);
  const read = file => fs.readFileSync(path.join(cwd, file), 'utf8');
  function write(file, content) {
    const target = path.join(cwd, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  git('init', '-q', '-b', 'main', '--template=');
  node(sourceCli, '--codex', '--claude', '--global');
  cli('codex', ['init', '--verify', verify, '--goal', goal, '--no-agents-md']);
  write(source, 'module.exports = profile => profile;\n');
  git('add', '.');
  git('commit', '-qm', 'Initial profile fixture');
  git('tag', 'v1.0.0');
  git('switch', '-qc', 'public-profile');
  return { home, cli, git, node, read, write };
}

test('installed roles carry the public profile change across review and security handoffs', async t => {
  const { home, cli, git, node, read, write } = fixture(t);

  await t.test('each installed skill names its corresponding installed agent on both hosts', () => {
    for (const [host, skills, ext] of [['codex', '.agents/skills', 'toml'], ['claude', '.claude/skills', 'md']]) {
      for (const [skill, role] of [
        ['god-plan', 'god-planner'], ['god-build', 'god-executor'],
        ['god-review', 'god-reviewer'], ['god-harden', 'god-security-auditor']
      ]) {
        const body = fs.readFileSync(path.join(home, skills, skill, 'SKILL.md'), 'utf8');
        assert.ok(body.includes(role), host + ' ' + skill + ' must name ' + role);
        const definition = fs.readFileSync(path.join(home, '.' + host, 'agents', role + '.' + ext), 'utf8');
        const name = ext === 'toml' ? 'name = "' + role + '"' : 'name: ' + role;
        assert.ok(definition.split('\n').includes(name), host + ' ' + role);
      }
    }
  });

  const json = (host, args, exit) => JSON.parse(cli(host, [...args, '--json'], exit));
  const handoff = () => json('codex', ['status', '--handoff']);
  const fingerprint = host => json(host, ['fingerprint']).tree;
  const check = () => json('codex', ['verify', verify, '--timeout', '15']);
  const attest = (kind, tree, summary) => [
    'record', kind, '--pass', '--expect-tree', tree, '--summary', summary,
    ...(kind === 'review' ? ['--builder', builder] : []), '--reviewer', reviewer
  ];
  function assertGate(tree, verifyOk, reviewOk, hardenOk) {
    const expected = verifyOk && reviewOk && hardenOk;
    const gate = json('claude', ['gate', 'ship'], expected ? 0 : 1);
    assert.equal(gate.ok, expected);
    assert.equal(gate.tree, tree);
    assert.equal(gate.tier, 'high');
    for (const [kind, ok] of [['verify', verifyOk], ['review', reviewOk], ['harden', hardenOk]]) {
      assert.equal(gate.checks.find(item => item.name === kind).ok, ok, kind);
    }
  }

  // The planner's acceptance example becomes the executor's test input and expected output.
  const plannerDraft = planTemplate({ goal }).replace(
    '(requirement). Done when: (observable check).',
    'Project a public name from the stored profile. Done when: {"name":"Ada"} is the entire result.'
  );
  write(plan, plannerDraft);
  write(state, stateTemplate({ project: 'profile', stage: 'build', goal, verify }));
  cli('codex', ['lint']);
  assert.equal(handoff().stage, 'build');
  const acceptance = JSON.parse(read(plan).match(/Done when: (\{[^\n]+\}) is the entire result\./)[1]);
  const profileTest = [
    "const assert = require('node:assert/strict');",
    "const test = require('node:test');",
    "const publicProfile = require('../" + source + "');",
    "test('returns only the public name', () => {",
    '  const expected = ' + JSON.stringify(acceptance) + ';',
    "  assert.deepEqual(publicProfile({ ...expected, email: 'private@example.test' }), expected);",
    '});\n'
  ].join('\n');
  write(spec, profileTest);
  assert.match(cli('codex', ['verify', verify, '--timeout', '15'], 1), /AssertionError/);
  write(source, 'module.exports = profile => ({ name: profile.name });\n');
  const verified = check();
  assert.equal(verified.ok, true);

  // A fresh reviewer accepts the projection. The auditor probes a different input shape.
  const reviewedTree = fingerprint('claude');
  assert.equal(reviewedTree, verified.tree);
  assert.match(node(spec), /returns only the public name/);
  const review = json('claude', attest('review', reviewedTree, 'Exact public projection passes the accepted test.'));
  assert.equal(review.tree, reviewedTree);
  const vulnerable = { name: { email: 'private@example.test' } };
  const auditTree = fingerprint('claude');
  assert.equal(auditTree, review.tree);
  const actual = JSON.parse(node('-p', 'JSON.stringify(require("./' + source + '")(' + JSON.stringify(vulnerable) + '))'));
  assert.deepEqual(actual, vulnerable);
  const finding = 'Public name leaks the nested ' + Object.keys(actual.name)[0] + ' field.';
  cli('claude', ['record', 'harden', '--fail', '--reviewer', reviewer, '--summary', finding]);
  assertGate(reviewedTree, true, true, false);

  // The audit finding adds a failing acceptance test before the executor fixes the code.
  write(plan, read(plan).replace('## Non-goals', '- R2: Reject non-string names. Done when: object-valued names throw TypeError.\n\n## Non-goals'));
  assert.match(read(plan), /object-valued names throw TypeError/);
  write(spec, profileTest + "test('rejects object-valued names', () => {\n"
    + '  assert.throws(() => publicProfile(' + JSON.stringify(actual) + '), TypeError);\n});\n');
  assert.match(cli('codex', ['verify', verify, '--timeout', '15'], 1), /Missing expected exception/);
  write(source, [
    'module.exports = profile => {',
    '  const name = profile?.name;',
    "  if (typeof name !== 'string') throw new TypeError('name must be a string');",
    '  return { name };',
    '};\n'
  ].join('\n'));
  const fixedTree = fingerprint('codex');
  assert.notEqual(fixedTree, auditTree);
  assertGate(fixedTree, false, false, false);
  assert.match(cli('claude', attest('review', reviewedTree, 'Reusing the old review.'), 2), /fingerprint|changed/i);
  assert.equal(check().tree, fixedTree);
  assertGate(fixedTree, true, false, false);

  // Wrong sequence: a new audit and a saved done stage cannot replace fresh review.
  const freshAuditTree = fingerprint('claude');
  assert.match(node(spec), /rejects object-valued names/);
  const audit = json('claude', attest('harden', freshAuditTree, 'Object-valued name rejected in the regression test.'));
  assert.equal(audit.tree, fixedTree);
  assert.equal(audit.reviewer, reviewer);
  write(state, stateTemplate({ project: 'profile', stage: 'done', goal, verify }));
  git('add', state, plan, source, spec);
  git('commit', '-qm', 'Save the corrected public profile');
  assertGate(fixedTree, true, false, true);
  await t.test('a fresh audit alone leaves a prematurely finished handoff blocked', () => {
    const premature = handoff();
    assert.deepEqual(premature.evidence.current, { check: 'pass', review: 'none', harden: 'pass', ship: 'none' });
    assert.equal(premature.outcome.status, 'blocked');
  });

  // Corrected sequence: obtain a new independent review of exactly the fixed code.
  const freshReviewTree = fingerprint('claude');
  assert.equal(freshReviewTree, fixedTree);
  assert.match(node(spec), /returns only the public name[\s\S]*rejects object-valued names/);
  const freshReview = json('claude', attest('review', freshReviewTree, 'Projection and object-valued name rejection both pass.'));
  assert.deepEqual(freshReview.builders, [builder]);
  assert.equal(freshReview.reviewer, reviewer);
  assert.equal(freshReview.tree, fixedTree);
  assertGate(fixedTree, true, true, true);
  assert.equal(handoff().outcome.status, 'complete');
});
