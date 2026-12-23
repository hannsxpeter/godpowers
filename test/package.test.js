const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const frontmatter = require('../lib/frontmatter');
const install = require('../lib/install');

const SRC = path.join(__dirname, '..');
const pkg = require('../package.json');
const readText = rel => fs.readFileSync(path.join(SRC, rel), 'utf8');
const COMMANDS = ['god', 'god-init', 'god-plan', 'god-build', 'god-review', 'god-harden', 'god-ship', 'god-status'];

test('every skill has a name matching its folder and a description', () => {
  const names = install.listSkills(SRC);
  assert.deepEqual(names.sort(), [...COMMANDS, 'godpowers'].sort());
  for (const name of names) {
    const doc = frontmatter.parse(readText(`skills/${name}/SKILL.md`));
    assert.deepEqual(doc.diagnostics, [], name);
    assert.equal(doc.data.name, name);
    assert.ok(doc.data.description && doc.data.description.length > 40, name);
  }
});

test('god-status routes ordinary catch-up requests to read-only triage', () => {
  const { data, body } = frontmatter.parse(readText('skills/god-status/SKILL.md'));
  assert.match(data.description, /\bcatch up\b/i);
  assert.match(data.description, /\bcatch me up\b/i);
  assert.match(body, /status --handoff[^\n]*--base "<base>"[^\n]*comparison ref/i);
  assert.match(body, /outcome.*reason.*source/i);
  assert.match(body, /continue, revise, or retire/i);
  assert.match(body, /read-only[^.]*\bT3\b/i);
});

test('review skills retain the printed fingerprint for recording in a separate shell', () => {
  for (const kind of ['review', 'harden']) {
    const { body } = frontmatter.parse(readText(`skills/god-${kind}/SKILL.md`));
    const capture = body.indexOf('`npx -y @hxp-tools/godpowers@7 fingerprint`');
    const record = body.indexOf(`npx -y @hxp-tools/godpowers@7 record ${kind} --pass --expect-tree "<saved hash>"`);
    assert.ok(capture >= 0 && record > capture, kind);
    assert.match(body.slice(capture, record), /save the printed hash in the .*brief/i, kind);
    assert.match(body.slice(record), /start a new round if the hash is lost or the worktree changed/i, kind);
  }
});

test('each collaborative stage names its default specialist and honors local policy', () => {
  for (const [stage, specialist] of Object.entries({
    plan: 'god-planner',
    build: 'god-executor',
    review: 'god-reviewer',
    harden: 'god-security-auditor'
  })) {
    const skill = readText(`skills/god-${stage}/SKILL.md`);
    assert.match(skill, new RegExp(`\\b${specialist}\\b`), stage);
    assert.match(skill, /project policy/i, stage);
    assert.match(skill, /fallback/i, stage);
  }

  const shared = readText('skills/godpowers/SKILL.md');
  assert.match(shared, /preset[^.]*model[^.]*effort[^.]*read-only/i);
  assert.match(shared, /lead[^.]*records[^.]*evidence/i);
});

test('review and hardening pass examples require participant provenance', () => {
  const review = readText('skills/god-review/SKILL.md');
  assert.match(review, /fresh session separate from every builder/i);
  assert.match(review, /record review --pass[^\n`]*--builder "<provider\/model\/effort>"[^\n`]*--reviewer "<provider\/model\/effort>"/);
  assert.match(review, /repeat `--builder` for each distinct builder provider\/model\/effort/i);
  assert.doesNotMatch(review, /omit `--reviewer`/i);

  const harden = readText('skills/god-harden/SKILL.md');
  assert.match(harden, /auditor independence from builders before dispatch/i);
  assert.match(harden, /record harden --pass[^\n`]*--reviewer "<provider\/model\/effort>"/);
  assert.doesNotMatch(harden, /--reviewer[^\n]*if delegated/i);
});

test('the lead checks CLI compatibility before recording review or audit passes', () => {
  const shared = readText('skills/godpowers/SKILL.md');
  assert.match(shared, /before any review or audit PASS[^.]*lead[^.]*same CLI[^.]*help[^.]*`--builder`/i);
  assert.match(shared, /if absent[^.]*stop[^.]*update the CLI[^.]*before recording/i);
});

for (const agent of ['god-reviewer', 'god-security-auditor']) {
  test(`${agent} requests original output for checks blocked by permissions`, () => {
    const { body } = frontmatter.parse(readText(`agents/${agent}.md`));
    assert.match(body, /permissions block a check[^.]*lead[^.]*original output/i);
    assert.match(body, /report any unverifiable gaps/i);
    assert.match(body, /never change permissions/i);
  });
}

test('stages use a shared risk base and hardening fixes require renewed checks and review', () => {
  const shared = readText('skills/godpowers/SKILL.md');
  assert.match(shared, /same .*base.*for .*risk.*review.*gate/i);
  assert.match(shared, /misses a trust boundary[^.]*`risk:`[^.]*matching/i);
  assert.match(shared, /low[^.]*check[^.]*normal[^.]*review[^.]*high[^.]*security/i);
  for (const stage of ['god', 'god-review', 'god-harden', 'god-ship']) {
    assert.match(readText(`skills/${stage}/SKILL.md`), /same [^;\n.]*base/i, stage);
  }

  const harden = readText('skills/god-harden/SKILL.md');
  assert.match(harden, /same builder[^\n]*regression tests[^\n]*verify[^\n]*\/god-review[^\n]*fresh fingerprint/i);
  assert.match(harden, /current[^.]*passes[^.]*stage/i);
  assert.doesNotMatch(readText('skills/god-review/SKILL.md'), /trust boundary, or the user asked to ship/i);
});

test('every agent has a name, description, and tools, and skills only reference shipped agents and commands', () => {
  const agents = install.listAgents(SRC).map(file => file.replace(/\.md$/, ''));
  assert.deepEqual(agents, ['god-executor', 'god-planner', 'god-reviewer', 'god-security-auditor']);
  for (const name of agents) {
    const doc = frontmatter.parse(readText(`agents/${name}.md`));
    assert.equal(doc.data.name, name);
    assert.ok(doc.data.description);
    assert.ok(doc.data.tools);
  }
  const shipped = new Set([...COMMANDS, 'godpowers', ...agents]);
  for (const rel of [...install.listSkills(SRC).map(n => `skills/${n}/SKILL.md`), ...agents.map(a => `agents/${a}.md`), 'README.md']) {
    for (const ref of readText(rel).match(/\bgod(?:-[a-z]+)+\b/g) || []) {
      assert.ok(shipped.has(ref), `${rel} references ${ref}, which is not shipped`);
    }
  }
});

test('check examples show an explicit command or a pinned template', () => {
  const files = [
    ...install.listSkills(SRC).map(name => `skills/${name}/SKILL.md`),
    ...install.listAgents(SRC).map(file => `agents/${file}`),
    'README.md', 'docs/reference.md'
  ];
  for (const file of files) {
    const commands = readText(file).matchAll(/\bgodpowers(?:@[\w.^~-]+|\.js(?:\\?")?)?[ \t]+(verify|fast)\b([^`\r\n]*)/g);
    for (const [example, action, args] of commands) {
      const required = action === 'fast' ? /^(?:--hook\s+)?--expect\s+(['"]).+?\1/ : /^(?:--waive\s+)?(['"]).+?\1/;
      assert.match(args.trim(), required, `${file}: ${example}`);
    }
  }
});

test('version numbers agree across the package, plugin, marketplace, and changelog', () => {
  const lock = JSON.parse(readText('package-lock.json'));
  assert.equal(lock.version, pkg.version, 'lockfile version');
  assert.equal(lock.packages[''].version, pkg.version, 'root package in lockfile');
  const plugin = JSON.parse(readText('.claude-plugin/plugin.json'));
  const market = JSON.parse(readText('.claude-plugin/marketplace.json'));
  assert.equal(plugin.version, pkg.version);
  assert.equal(market.plugins[0].version, pkg.version);
  assert.equal(market.plugins[0].name, plugin.name);
  const readme = readText('README.md');
  assert.ok(readme.includes(`[![Release ${pkg.version}]`), 'release badge label');
  assert.ok(readme.includes(`/badge/release-v${pkg.version}-`), 'release badge version');
  assert.ok(readme.includes(`/releases/tag/v${pkg.version})`), 'release badge link');
  const series = pkg.version.split('.').slice(0, 2).join('.');
  assert.ok(readme.split(/\r?\n/).includes(`## What's new in ${series}`), 'README release heading');
  assert.ok(readme.includes(`[New in ${series}](#whats-new-in-${series.replace('.', '')})`), 'README release link');
  const example = readText('docs/reference.md').replace(/\r\n/g, '\n');
  const folder = `godpowers-${pkg.version}`;
  assert.ok(example.includes(`--branch v${pkg.version} https://github.com/hannsxpeter/godpowers.git ${folder}\ncd ${folder}\n`), 'install from the current tag');
  assert.ok(readText('CONTRIBUTING.md').split(/\r?\n/).includes(`from=${pkg.version}`), 'rollback example starts from this version');
  assert.match(readText('CHANGELOG.md'), new RegExp(`## \\[${pkg.version.replace(/\./g, '\\.')}\\]`));
  assert.equal(pkg.dependencies, undefined, 'no production dependencies');
});

test('every skill that delegates makes subagent sizing an explicit step', () => {
  for (const name of install.listSkills(SRC)) {
    const text = readText(`skills/${name}/SKILL.md`);
    if (!/subagent/i.test(text)) continue;
    assert.match(text, /pass both explicitly/, `${name}: the agent must pass model and effort explicitly`);
    assert.match(text, /never let it inherit/i, `${name}: a subagent must not inherit the session's model and effort`);
  }
});

test('the README documents every command and the CLI', () => {
  const readme = readText('README.md');
  for (const name of COMMANDS) assert.ok(readme.includes(`/${name}`), name);
  for (const command of ['init', 'migrate', 'clean', 'status', 'verify', 'record', 'gate', 'lint', 'doctor', 'budget']) {
    assert.ok(readme.includes(`godpowers ${command}`) || readme.includes(`godpowers@7 ${command}`), command);
  }
});

test('both Council entry points use the same installed protocol and existing roles', async () => {
  const result = await require('./helpers').run(['help', '--workflow'], { cwd: SRC });
  assert.equal(result.code, 0, result.err);
  for (const name of ['god-review', 'god-harden']) {
    const text = readText('skills/' + name + '/SKILL.md');
    assert.match(text, /--council/);
    assert.match(text, /--deep/);
    assert.match(text, /help --workflow/);
  }
  for (const field of ['--round-stdin', 'god-reviewer', 'god-security-auditor', 'checkId', 'reviewId', 'dispositions', 'prerequisites']) {
    assert.ok(result.out.includes(field), field);
  }
  for (const name of ['god-planner', 'god-executor', 'god-reviewer', 'god-security-auditor']) {
    assert.match(readText('agents/' + name + '.md'), /lead/i);
  }
});
