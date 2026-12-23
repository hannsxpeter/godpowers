const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const install = require('../lib/install');
const { parse } = require('../lib/frontmatter');
const { read, run, tempDir, write } = require('./helpers');

const SRC = path.join(__dirname, '..');
const SKILLS = ['god', 'god-build', 'god-harden', 'god-init', 'god-plan', 'god-review', 'god-ship', 'god-status', 'godpowers'];
const AGENTS = ['god-executor', 'god-planner', 'god-reviewer', 'god-security-auditor'];

function sandbox(t, xdg) {
  const root = tempDir('gp-opencode-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const cwd = path.join(root, 'project');
  fs.mkdirSync(home);
  fs.mkdirSync(cwd);
  const env = { HOME: home, USERPROFILE: home, APPDATA: '', XDG_CONFIG_HOME: xdg === true ? path.join(root, 'config') : xdg || '' };
  return { root, home, cwd, env };
}

async function cli(opts, ...args) {
  const result = await run(args, opts);
  assert.equal(result.code, 0, result.err);
  return result.out;
}

async function diagnose(opts, ...args) {
  return JSON.parse(await cli(opts, 'doctor', '--json', ...args)).runtimes.find(host => host.key === 'opencode');
}

function assertNative(profile) {
  assert.deepEqual(fs.readdirSync(profile).sort(), ['agents', 'skills']);
  assert.deepEqual(fs.readdirSync(path.join(profile, 'skills')).sort(), SKILLS);
  assert.deepEqual(fs.readdirSync(path.join(profile, 'agents')).sort(), AGENTS.map(name => name + '.md'));
  for (const name of SKILLS) {
    assert.deepEqual(fs.readdirSync(path.join(profile, 'skills', name)), ['SKILL.md']);
    const installed = parse(read(profile, `skills/${name}/SKILL.md`));
    const source = parse(read(SRC, `skills/${name}/SKILL.md`));
    assert.deepEqual(installed.data, { name, description: source.data.description });
    assert.equal(installed.body, source.body);
    assert.deepEqual(installed.diagnostics, []);
  }
  for (const name of AGENTS) {
    const source = parse(read(SRC, `agents/${name}.md`));
    const installed = read(profile, `agents/${name}.md`);
    const reviewerPermissions = 'permissions:\n  - action: edit\n    resource: "*"\n    effect: deny\n  - action: shell\n    resource: "*"\n    effect: ask\n';
    assert.equal(parse(installed).body, source.body);
    const header = installed.split('\n---\n')[0].replace(/^#.*\n/gm, '');
    assert.equal(header, `---\nname: ${name}\ndescription: ${source.data.description}\nmode: subagent${name === 'god-executor' ? '' : '\n' + reviewerPermissions.trimEnd()}`);
  }
}

test('OpenCode standalone global installation uses native skills and subagents', async t => {
  const opts = sandbox(t);
  const profile = path.join(opts.home, '.config/opencode');
  const output = await cli(opts, '--opencode', '--global');
  assert.match(output, /OpenCode: 9 skills .* 4 agents/);
  assert.match(output, /Restart OpenCode and ask it to use the god-init skill, then the god skill/);
  assert.doesNotMatch(output.split('\n').at(-2), /\/god/);
  assertNative(profile);
  assert.equal(fs.existsSync(path.join(opts.home, '.opencode')), false);
  const info = await diagnose(opts);
  assert.deepEqual(info.skills, { expected: 9, missing: [] });
  assert.deepEqual(info.agents, { expected: 4, missing: [] });
  assert.deepEqual(info.legacy, []);
  assert.equal(info.hooks, null);
});

test('OpenCode uses absolute XDG config, relative XDG falls back, and an explicit home stays isolated', async t => {
  const opts = sandbox(t, true);
  await cli(opts, '--all', '--global');
  const profile = path.join(opts.env.XDG_CONFIG_HOME, 'opencode');
  assertNative(profile);
  assert.equal(fs.existsSync(path.join(opts.home, '.config/opencode')), false);
  assert.deepEqual((await diagnose(opts)).skills.missing, []);
  const explicit = path.join(opts.root, 'explicit-home');
  const oldXdg = process.env.XDG_CONFIG_HOME;
  try {
    process.env.XDG_CONFIG_HOME = opts.env.XDG_CONFIG_HOME;
    install.install('opencode', { srcDir: SRC, base: explicit });
  } finally {
    if (oldXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = oldXdg;
  }
  assertNative(path.join(explicit, '.config/opencode'));
  await cli(opts, '--all', '--global', '--uninstall');
  assert.equal(await diagnose(opts), undefined);
  const relative = { ...opts, env: { ...opts.env, XDG_CONFIG_HOME: 'relative-config' } };
  await cli(relative, '--opencode', '--global');
  assertNative(path.join(opts.home, '.config/opencode'));
  assert.equal(fs.existsSync(path.join(opts.cwd, 'relative-config')), false);
});

test('OpenCode local install, doctor, reinstall and uninstall stay inside the project', async t => {
  const opts = sandbox(t, true);
  const profile = path.join(opts.cwd, '.opencode');
  await cli(opts, '--opencode', '--local');
  const skill = read(profile, 'skills/god/SKILL.md');
  const agent = read(profile, 'agents/god-reviewer.md');
  await cli(opts, '--opencode', '--local');
  assertNative(profile);
  assert.equal(read(profile, 'skills/god/SKILL.md'), skill);
  assert.equal(read(profile, 'agents/god-reviewer.md'), agent);
  assert.deepEqual((await diagnose(opts, '--local')).skills.missing, []);
  assert.equal(await diagnose(opts), undefined);
  write(profile, 'skills/god/custom-note.txt', 'user note');
  write(profile, 'skills/god-custom/SKILL.md', 'custom skill');
  write(profile, 'agents/god-custom.md', 'custom agent');
  write(profile, 'opencode.json', '{"model":"custom/model"}');
  await cli(opts, '--opencode', '--local', '--uninstall');
  assert.deepEqual(fs.readdirSync(path.join(profile, 'skills')).sort(), ['god', 'god-custom']);
  assert.deepEqual(fs.readdirSync(path.join(profile, 'skills/god')), ['custom-note.txt']);
  assert.deepEqual(fs.readdirSync(path.join(profile, 'agents')), ['god-custom.md']);
  assert.equal(read(profile, 'opencode.json'), '{"model":"custom/model"}');
  assert.equal(await diagnose(opts, '--local'), undefined);
  assert.match(await cli(opts, '--opencode', '--local', '--uninstall'), /nothing to remove/);
  assert.equal(fs.existsSync(opts.env.XDG_CONFIG_HOME), false);
});

test('OpenCode upgrades old stock flat installs while preserving custom files and links', { skip: process.platform === 'win32' }, async t => {
  const opts = sandbox(t);
  const legacy = path.join(opts.home, '.opencode');
  const profile = path.join(opts.home, '.config/opencode');
  for (const name of SKILLS) write(legacy, `skills/${name}.md`, read(SRC, `skills/${name}/SKILL.md`));
  for (const name of AGENTS) write(legacy, `agents/${name}.md`, read(SRC, `agents/${name}.md`));
  write(legacy, 'skills/god-build.md', 'modified stock skill');
  write(legacy, 'skills/god-custom.md', 'custom skill');
  write(legacy, 'agents/god-custom.md', 'custom agent');
  write(legacy, 'godpowers/keep.txt', 'unrelated folder');
  const victim = write(opts.root, 'user-agent.md', 'keep me');
  fs.unlinkSync(path.join(legacy, 'agents/god-reviewer.md'));
  fs.symlinkSync(victim, path.join(legacy, 'agents/god-reviewer.md'));
  write(profile, 'skills/god-custom/SKILL.md', 'native custom skill');
  write(profile, 'agents/god-other.md', 'native custom agent');
  write(profile, 'opencode.json', '{}');
  const info = await diagnose(opts);
  assert.deepEqual(info.skills.missing, SKILLS);
  assert.deepEqual(info.agents.missing, AGENTS);
  assert.match(info.legacy.join(' '), /\.opencode/);
  await cli(opts, '--opencode', '--global');
  assert.deepEqual(fs.readdirSync(path.join(legacy, 'skills')).sort(), ['god-build.md', 'god-custom.md']);
  assert.deepEqual(fs.readdirSync(path.join(legacy, 'agents')).sort(), ['god-custom.md', 'god-reviewer.md']);
  assert.equal(read(legacy, 'skills/god-build.md'), 'modified stock skill');
  assert.equal(read(legacy, 'godpowers/keep.txt'), 'unrelated folder');
  assert.ok(fs.lstatSync(path.join(legacy, 'agents/god-reviewer.md')).isSymbolicLink());
  assert.equal(fs.readFileSync(victim, 'utf8'), 'keep me');
  assert.deepEqual((await diagnose(opts)).skills.missing, []);
  assert.deepEqual((await diagnose(opts)).agents.missing, []);
  const doctor = await cli(opts, 'doctor');
  assert.match(doctor, /Inspect .*manually/);
  assert.doesNotMatch(doctor, /Reinstall to migrate/);
  await cli(opts, '--opencode', '--global', '--uninstall');
  assert.equal(read(profile, 'opencode.json'), '{}');
  assert.deepEqual(fs.readdirSync(path.join(profile, 'skills')), ['god-custom']);
  assert.deepEqual(fs.readdirSync(path.join(profile, 'agents')), ['god-other.md']);
});

test('OpenCode upgrades stock local flat agents and skills without scanning the global profile', async t => {
  const opts = sandbox(t);
  const profile = path.join(opts.cwd, '.opencode');
  const rawAgent = read(SRC, 'agents/god-executor.md');
  const rawSkill = read(SRC, 'skills/god/SKILL.md');
  write(profile, 'agents/god-executor.md', rawAgent);
  write(profile, 'skills/god.md', rawSkill);
  write(opts.home, '.opencode/agents/god-executor.md', rawAgent);
  const info = await diagnose(opts, '--local');
  assert.ok(info.agents.missing.includes('god-executor'));
  assert.ok(info.skills.missing.includes('god'));
  assert.match(info.legacy.join(' '), /\.opencode/);
  await cli(opts, '--opencode', '--local');
  assertNative(profile);
  assert.equal(read(opts.home, '.opencode/agents/god-executor.md'), rawAgent);
});

test('OpenCode refuses conflicts and symlinked targets before modifying adjacent hosts', { skip: process.platform === 'win32' }, async t => {
  const opts = sandbox(t);
  const victim = write(opts.root, 'external/skills/god/SKILL.md', 'outside project');
  const link = path.join(opts.cwd, '.opencode');
  fs.symlinkSync(path.join(opts.root, 'external'), link);
  for (const args of [['--local'], ['--local', '--uninstall']]) {
    const result = await run(['--claude', '--opencode', ...args], opts);
    assert.equal(result.code, 2);
    assert.match(result.err, /local install cannot use symbolic link/);
    assert.equal(fs.existsSync(path.join(opts.cwd, '.claude')), false);
  }
  assert.equal(await diagnose(opts, '--local'), undefined);
  fs.unlinkSync(link);
  write(opts.cwd, '.opencode/skills/god/SKILL.md', 'custom content at stock path');
  const result = await run(['--claude', '--opencode', '--local'], opts);
  assert.equal(result.code, 2);
  assert.match(result.err, /god.*SKILL\.md/);
  assert.equal(fs.existsSync(path.join(opts.cwd, '.claude')), false);
  await cli(opts, '--opencode', '--local', '--uninstall');
  assert.equal(read(opts.cwd, '.opencode/skills/god/SKILL.md'), 'custom content at stock path');

  fs.mkdirSync(path.join(opts.home, '.config/opencode'), { recursive: true });
  fs.symlinkSync(path.join(opts.root, 'external/skills'), path.join(opts.home, '.config/opencode/skills'));
  const global = await run(['--opencode', '--global'], opts);
  assert.equal(global.code, 2);
  assert.match(global.err, /symbolic link/);
  assert.equal(await diagnose(opts), undefined);
  assert.equal(fs.readFileSync(victim, 'utf8'), 'outside project');
});

test('OpenCode preserves an exact unmanaged native file and a changed managed file', async t => {
  const opts = sandbox(t);
  const profile = path.join(opts.cwd, '.opencode');
  const source = parse(read(SRC, 'skills/god/SKILL.md'));
  const native = ['---', 'name: god', `description: ${source.data.description}`, '---', source.body].join('\n');
  write(profile, 'skills/god/SKILL.md', native);
  await cli(opts, '--opencode', '--local');
  assert.equal(read(profile, 'skills/god/SKILL.md'), native);
  assert.deepEqual((await diagnose(opts, '--local')).skills.missing, []);
  const customized = read(profile, 'agents/god-reviewer.md') + '\nExtra local instructions.\n';
  write(profile, 'agents/god-reviewer.md', customized);
  await cli(opts, '--opencode', '--local', '--uninstall');
  assert.equal(read(profile, 'skills/god/SKILL.md'), native);
  assert.equal(read(profile, 'agents/god-reviewer.md'), customized);
  assert.equal(fs.existsSync(path.join(profile, 'agents/god-executor.md')), false);
});

test('OpenCode binds migration and native ownership to the original role and path', async t => {
  const opts = sandbox(t);
  const legacy = path.join(opts.home, '.opencode');
  const profile = path.join(opts.home, '.config/opencode');
  // Match the exact flat files the last legacy release shipped, even as the current roles evolve.
  const executor = read(SRC, 'test/fixtures/opencode-7.5.1/god-executor.txt');
  const review = read(SRC, 'test/fixtures/opencode-7.5.1/god-reviewer.txt');
  write(legacy, 'agents/god-executor.md', executor);
  write(legacy, 'agents/god-planner.md', review);
  const newerSources = path.join(opts.root, 'sources');
  write(newerSources, 'skills/god/SKILL.md', read(SRC, 'skills/god/SKILL.md'));
  write(newerSources, 'agents/god-executor.md', executor + '\nNew executor body.\n');
  write(newerSources, 'agents/god-planner.md', read(SRC, 'agents/god-planner.md'));
  install.install('opencode', { srcDir: newerSources, base: opts.home });
  assert.equal(fs.existsSync(path.join(legacy, 'agents/god-executor.md')), false, 'unchanged 7.5.1 legacy content migrates after the source changes');
  assert.equal(read(legacy, 'agents/god-planner.md'), review, 'stock content at a different legacy path stays');
  const installed = read(profile, 'agents/god-executor.md');
  write(profile, 'agents/god-planner.md', installed);
  const info = await diagnose(opts);
  assert.ok(info.agents.missing.includes('god-planner'));
  assert.ok(info.agents.missing.includes('god-executor'));
  assert.match(await cli(opts, 'doctor'), /Reinstall to update outdated OpenCode files/);
  await cli(opts, '--opencode', '--global', '--uninstall');
  assert.equal(read(profile, 'agents/god-planner.md'), installed, 'a valid marker at a different path stays');
  assert.equal(fs.existsSync(path.join(profile, 'agents/god-executor.md')), false);
});

test('OpenCode recognizes a v7.0.0 flat agent when migrating locally', async t => {
  const opts = sandbox(t);
  const legacyExecutor = [
    "---",
    "name: god-executor",
    "description: Implements one planned slice test-first in a fresh context and returns the files changed plus the test result. Does not commit.",
    "tools: Read, Edit, Write, Bash, Grep, Glob",
    "---",
    "",
    "You implement exactly one slice of a Godpowers plan. You get the slice, its \"Done when\" check, the files involved, and the verify command.",
    "",
    "1. Read the files you will change and their tests. Match the existing style.",
    "2. Write a test for the check and watch it fail, then make the smallest change that makes it pass. Stay inside the slice; note anything else you find instead of fixing it.",
    "3. Run the targeted tests, then the verify command, directly until they pass. Never delete, skip, or weaken a test to get green.",
    "4. Do not commit, and do not edit `.godpowers/` files. The orchestrator records the check once for the combined code with `npx -y godpowers@7 verify`, so do not record it yourself.",
    "5. Return the files changed, what the test proves, the test result (pass, or fail with the output), and any follow-ups.",
    ""
  ].join('\n');
  write(opts.cwd, '.opencode/agents/god-executor.md', legacyExecutor);
  assert.match(await cli(opts, 'doctor', '--local'), /Reinstall to migrate stock files/);
  await cli(opts, '--opencode', '--local');
  assertNative(path.join(opts.cwd, '.opencode'));
});

test('OpenCode updates an outdated managed file after doctor reports the content drift', async t => {
  const opts = sandbox(t);
  const profile = path.join(opts.home, '.config/opencode');
  const olderSources = path.join(opts.root, 'older-sources');
  const source = read(SRC, 'agents/god-executor.md');
  write(olderSources, 'skills/god/SKILL.md', read(SRC, 'skills/god/SKILL.md'));
  write(olderSources, 'agents/god-executor.md', source + '\nOld instructions.\n');
  install.install('opencode', { srcDir: olderSources, base: opts.home });
  assert.deepEqual((await diagnose(opts)).agents.missing, AGENTS);
  await cli(opts, '--opencode', '--global');
  assertNative(profile);
  assert.deepEqual((await diagnose(opts)).agents.missing, []);
});

test('OpenCode supports linked global config and profile roots while rejecting unsafe targets', { skip: process.platform === 'win32' }, async t => {
  const opts = sandbox(t);
  const target = path.join(opts.root, 'native-profile');
  const config = path.join(opts.root, 'dotfiles');
  const link = path.join(config, 'opencode');
  fs.mkdirSync(target);
  fs.mkdirSync(config);
  fs.symlinkSync(config, path.join(opts.home, '.config'));
  fs.symlinkSync(target, link);
  await cli(opts, '--opencode', '--global');
  assertNative(target);
  assert.deepEqual((await diagnose(opts)).agents.missing, []);
  await cli(opts, '--opencode', '--global', '--uninstall');
  assert.equal(await diagnose(opts), undefined);
  assert.ok(fs.lstatSync(path.join(opts.home, '.config')).isSymbolicLink());
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  fs.unlinkSync(link);
  await cli(opts, '--opencode', '--global');
  assertNative(link);
  fs.renameSync(link, path.join(config, 'kept'));
  fs.symlinkSync(path.parse(opts.root).root, link);
  const result = await run(['--opencode', '--global'], opts);
  assert.equal(result.code, 2);
  assert.match(result.err, /OpenCode.*filesystem root/);
  fs.unlinkSync(link);
  fs.symlinkSync(opts.home, link);
  const atHome = await run(['--opencode', '--global'], opts);
  assert.equal(atHome.code, 2);
  assert.match(atHome.err, /OpenCode.*home directory/);
  assert.equal(fs.existsSync(path.join(opts.home, 'skills')), false);
});

test('OpenCode uses an exclusive copy after a hardlink EISDIR error', async t => {
  const opts = sandbox(t);
  const codes = ['EISDIR', 'ENOTSUP'];
  const link = t.mock.method(fs, 'linkSync', () => {
    throw Object.assign(new Error('filesystem refused the hardlink'), { code: codes[link.mock.callCount() % codes.length] });
  });
  await cli(opts, '--opencode', '--local');
  const profile = path.join(opts.cwd, '.opencode');
  assertNative(profile);
  await cli(opts, '--opencode', '--local', '--uninstall');
  assert.deepEqual(fs.readdirSync(path.join(profile, 'skills')), []);
});

test('Doctor warns about an invalid OpenCode profile and still reports other hosts', async t => {
  const opts = sandbox(t);
  await cli(opts, '--claude', '--global');
  const config = path.join(opts.home, '.config');
  const profile = write(config, 'opencode', 'not a directory');
  for (const invalid of process.platform === 'win32' ? ['file'] : ['file', 'broken link']) {
    if (invalid === 'broken link') {
      fs.unlinkSync(profile);
      fs.symlinkSync(path.join(opts.root, 'missing'), profile);
    }
    const data = JSON.parse(await cli(opts, 'doctor', '--json'));
    assert.deepEqual(data.runtimes.map(host => host.key), ['claude']);
    assert.equal(data.warnings.length, 1);
    assert.match(data.warnings[0], /OpenCode.*config/);
    assert.ok(data.warnings[0].includes(profile), data.warnings[0]);
    const output = await cli(opts, 'doctor');
    assert.match(output, /warning:.*OpenCode/);
    assert.ok(output.includes(profile), output);
    assert.match(output, /Claude Code.*\n  skills: 9\/9/);
    for (const args of [[], ['--uninstall']]) {
      const blocked = await run(['--all', '--global', ...args], opts);
      assert.equal(blocked.code, 2);
      assert.ok(blocked.err.includes(profile), blocked.err);
      assert.ok(fs.existsSync(path.join(opts.home, '.claude/skills/god/SKILL.md')));
      assert.ok(!fs.existsSync(path.join(opts.home, '.codex')));
    }
  }
});

test('OpenCode refuses an exclusive destination that appears after preflight', async t => {
  const opts = sandbox(t);
  const exists = Object.assign(new Error('destination appeared during installation'), { code: 'EEXIST' });
  let conflictingFile;
  t.mock.method(fs, 'linkSync', (_, target) => {
    conflictingFile = target;
    fs.writeFileSync(target, 'new user file');
    throw exists;
  });
  const copy = t.mock.method(fs, 'copyFileSync');
  const blocked = await run(['--opencode', '--local'], opts);
  assert.equal(blocked.code, 2);
  assert.match(blocked.err, /destination appeared during installation/);
  assert.equal(copy.mock.callCount(), 0);
  assert.equal(fs.readFileSync(conflictingFile, 'utf8'), 'new user file');
  assert.deepEqual(fs.readdirSync(path.dirname(conflictingFile)), ['SKILL.md']);
});
