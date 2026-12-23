const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const cli = require('../lib/cli');
const frontmatter = require('../lib/frontmatter');
const install = require('../lib/install');
const { doctor } = require('../lib/doctor');
const { RUNTIMES, resolveRuntime, devinConfigDir } = require('../lib/runtimes');
const { tempDir, write, run } = require('./helpers');

const SRC = path.join(__dirname, '..');
const SKILLS = install.listSkills(SRC);
const ROLES = install.listAgents(SRC).map(file => file.slice(0, -3));
const READ_ONLY = ROLES.filter(name => name !== 'god-executor');

function setup(t) {
  const home = tempDir('gp-devin-agy-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return { home, env: { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: '', APPDATA: '' } };
}
const names = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
const role = (dir, name) => frontmatter.parse(fs.readFileSync(path.join(dir, `${name}.md`), 'utf8'));
const devinHome = home => devinConfigDir(home, {});

test('renamed hosts keep their old flags and install once', async t => {
  for (const [flag, key] of [['--devin', 'devin'], ['--windsurf', 'devin'], ['--antigravity', 'antigravity'], ['--agy', 'antigravity'], ['--gemini', 'antigravity']]) {
    assert.deepEqual(cli.parseArgs([flag]).runtimes, [key], flag);
  }
  assert.equal(Object.hasOwn(RUNTIMES, 'windsurf') || Object.hasOwn(RUNTIMES, 'gemini'), false);
  const { home, env } = setup(t);
  write(home, '.windsurf/rules/god.md', 'old');
  const result = await run(['--devin', '--windsurf', '--gemini', '--agy', '--global'], { env });
  assert.equal(result.code, 0, result.err);
  assert.equal(result.out.match(/Devin: 9 skills/g)?.length, 1);
  assert.equal(result.out.match(/Antigravity: 9 skills/g)?.length, 1);
  assert.match(result.out, /removed files from earlier versions: .*\.windsurf/);
  for (const dir of [devinHome(home), path.join(home, '.gemini/config')]) {
    assert.deepEqual(names(path.join(dir, 'skills')), SKILLS);
    for (const name of SKILLS) assert.ok(fs.existsSync(path.join(dir, 'skills', name, 'SKILL.md')));
    assert.deepEqual(names(path.join(dir, 'agents')), ROLES.map(name => `${name}.md`));
  }
  const report = await run(['doctor'], { env });
  assert.match(report.out, /Devin\n  skills: 9\/9\n  agents: 4\/4/);
  assert.match(report.out, /Antigravity\n  skills: 9\/9\n  agents: 4\/4/);
});

test('roles use each host\'s own tool names and read-only roles cannot edit', t => {
  const { home } = setup(t);
  // Compare the header text, because the parser keeps a flow list as a string.
  const expected = {
    devin: { 'allowed-tools': '[read, grep, glob]' },
    antigravity: { tools: '[read_file]', commandExecutionPolicy: 'off' }
  };
  for (const [key, fields] of Object.entries(expected)) {
    const { runtime } = install.install(key, { srcDir: SRC, base: home });
    for (const name of ROLES) {
      const source = frontmatter.parse(fs.readFileSync(path.join(SRC, 'agents', `${name}.md`), 'utf8'));
      const { data, body } = role(runtime.agentsDir, name);
      const base = { name, description: source.data.description };
      assert.deepEqual(data, READ_ONLY.includes(name) ? { ...base, ...fields } : base, `${key} ${name}`);
      assert.equal(body, source.body);
    }
  }
});

test('an install or uninstall clears the folders of the former hosts and keeps other files', t => {
  const former = {
    devin: ['.windsurf/rules', '.windsurf/skills', '.windsurf/agents'],
    antigravity: ['.gemini/skills', '.gemini/agents', '.antigravity/skills', '.antigravity/agents']
  };
  for (const [key, dirs] of Object.entries(former)) {
    for (const [action, local] of [['install', false], ['uninstall', false], ['install', true], ['uninstall', true]]) {
      const { home } = setup(t);
      for (const dir of dirs) {
        write(home, `${dir}/god.md`, 'old');
        write(home, `${dir}/god-review.md`, 'old');
        write(home, `${dir}/goddesign.md`, 'mine');
        write(home, `${dir}/team.md`, 'mine');
      }
      const old = dirs[0].split('/')[0];
      write(home, `${old}/GODPOWERS_VERSION`, '6.0.0');
      write(home, `${old}/settings.json`, '{}');
      const before = doctor({ base: home, srcDir: SRC }).runtimes.find(host => host.key === key);
      assert.equal(before.legacy.length, dirs.length + 1, 'doctor reports leftovers before the new folder exists');
      install[action](key, { srcDir: SRC, base: home, local });
      for (const dir of dirs) assert.deepEqual(names(path.join(home, dir)), ['goddesign.md', 'team.md'], `${key} ${action} ${dir}`);
      assert.deepEqual(names(path.join(home, old)).filter(name => !fs.statSync(path.join(home, old, name)).isDirectory()), ['settings.json']);
      const after = doctor({ base: home, srcDir: SRC }).runtimes.find(host => host.key === key);
      if (action === 'install' && !local) assert.deepEqual(after.legacy, []);
      else assert.equal(after, undefined);
    }
  }
});

test('a former folder that links elsewhere is left alone', { skip: process.platform === 'win32' }, t => {
  const { home } = setup(t);
  install.install('codex', { srcDir: SRC, base: home });
  write(home, '.agents/GODPOWERS_VERSION', 'keep');
  fs.mkdirSync(path.join(home, '.windsurf'));
  fs.symlinkSync(path.join(home, '.agents/skills'), path.join(home, '.windsurf/skills'));
  fs.symlinkSync(path.join(home, '.agents'), path.join(home, '.antigravity'));
  install.install('devin', { srcDir: SRC, base: home });
  install.uninstall('antigravity', { srcDir: SRC, base: home });
  assert.deepEqual(names(path.join(home, '.agents/skills')), SKILLS);
  assert.equal(fs.readFileSync(path.join(home, '.agents/GODPOWERS_VERSION'), 'utf8'), 'keep');
});

test('a former folder that an active host links into is left alone', { skip: process.platform === 'win32' }, t => {
  for (const rel of ['.agents/skills', '.config/opencode/skills']) {
    const { home } = setup(t);
    write(home, '.gemini/skills/god/SKILL.md', 'in use');
    fs.mkdirSync(path.join(home, path.dirname(rel)), { recursive: true });
    fs.symlinkSync(path.join(home, '.gemini/skills'), path.join(home, rel));
    install.install('antigravity', { srcDir: SRC, base: home });
    install.uninstall('antigravity', { srcDir: SRC, base: home });
    assert.deepEqual(names(path.join(home, rel)), ['god'], rel);
  }
});

test('an unreadable former folder does not stop an install or doctor', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, t => {
  for (const rel of ['.windsurf', '.windsurf/rules']) {
    const { home } = setup(t);
    const locked = path.join(home, rel);
    write(home, '.windsurf/rules/god.md', 'old');
    fs.chmodSync(locked, 0);
    try {
      assert.equal(install.install('devin', { srcDir: SRC, base: home }).skills.length, SKILLS.length);
      assert.ok(doctor({ base: home, srcDir: SRC }).runtimes.some(host => host.key === 'devin'));
    } finally {
      fs.chmodSync(locked, 0o755);
    }
    assert.deepEqual(names(path.join(home, '.windsurf/rules')), ['god.md']);
  }
});

test('leftovers alone do not make doctor list a host without former folders', t => {
  const { home } = setup(t);
  write(home, '.agents/skills/god-mode/SKILL.md', 'someone else');
  assert.deepEqual(doctor({ base: home, srcDir: SRC }).runtimes, []);
});

test('project installs use the project folders and never touch the Codex skills', t => {
  const { home: project } = setup(t);
  install.install('codex', { srcDir: SRC, base: project, local: true });
  const codexSkill = path.join(project, '.agents/skills/god/SKILL.md');
  const before = fs.readFileSync(codexSkill, 'utf8');
  for (const [key, skills, agents] of [['devin', '.devin/skills', '.devin/agents'], ['antigravity', '.agent/skills', '.agent/agents']]) {
    install.install(key, { srcDir: SRC, base: project, local: true });
    assert.equal(fs.existsSync(path.join(project, '.agents/agents')), false, 'Devin would load roles from here');
    assert.deepEqual(names(path.join(project, skills)), SKILLS);
    assert.deepEqual(names(path.join(project, agents)), ROLES.map(name => `${name}.md`));
    install.uninstall(key, { srcDir: SRC, base: project, local: true });
    assert.deepEqual([...names(path.join(project, skills)), ...names(path.join(project, agents))], []);
    assert.equal(fs.readFileSync(codexSkill, 'utf8'), before);
  }
});

test('Devin follows the platform config directory', async t => {
  const { home, env } = setup(t);
  assert.equal(devinConfigDir(home, { XDG_CONFIG_HOME: '/xdg' }, 'linux'), path.join('/xdg', 'devin'));
  assert.equal(devinConfigDir(home, { XDG_CONFIG_HOME: 'relative' }, 'darwin'), path.join(home, '.config', 'devin'));
  assert.equal(devinConfigDir(home, { APPDATA: '/roaming', XDG_CONFIG_HOME: '/xdg' }, 'win32'), path.join('/roaming', 'devin'));
  assert.equal(devinConfigDir(home, {}, 'win32'), path.join(home, 'AppData', 'Roaming', 'devin'));
  const config = path.join(home, 'xdg');
  const result = await run(['--devin', '--global'], { env: { ...env, XDG_CONFIG_HOME: config, APPDATA: config } });
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(names(path.join(config, 'devin/skills')), SKILLS);
  const saved = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, APPDATA: process.env.APPDATA };
  Object.assign(process.env, { XDG_CONFIG_HOME: config, APPDATA: config });
  try {
    assert.equal(resolveRuntime('devin', { base: home }).homeDir, devinHome(home), 'an explicit home ignores the environment');
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const user = path.join(home, 'devin');
  fs.mkdirSync(user);
  const overlap = { HOME: user, USERPROFILE: user, XDG_CONFIG_HOME: home, APPDATA: home };
  const refused = await run(['--devin', '--global'], { env: overlap });
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /Devin config directory cannot be the home directory/);
  assert.deepEqual(names(user), []);
  assert.match((await run(['doctor'], { env: overlap })).out, /Devin profile unavailable/);
});
