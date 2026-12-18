const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir, run, write } = require('./helpers');

function sandbox(t) {
  const cwd = tempDir('gp-t3-');
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  return { cwd, env: { HOME: cwd, USERPROFILE: cwd, XDG_CONFIG_HOME: '' } };
}

test('T3 Code uses both provider installs, supports reinstall, and leaves T3 settings alone', async t => {
  const opts = sandbox(t);
  const settings = write(opts.cwd, '.t3/userdata/settings.json', '{"disabledSkills":["god"]}');
  for (let i = 0; i < 2; i++) {
    const result = await run(['--t3', '--global'], opts);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /T3 Code.*\$god/);
    assert.match(result.out, /Claude Code: 9 skills/);
    assert.match(result.out, /Codex: 9 skills/);
  }
  const doctor = await run(['doctor', '--json'], opts);
  const hosts = JSON.parse(doctor.out).runtimes;
  assert.deepEqual(hosts.map(host => host.key), ['claude', 'codex']);
  for (const host of hosts) {
    assert.deepEqual(host.skills.missing, []);
    assert.deepEqual(host.agents.missing, []);
    const groups = JSON.parse(fs.readFileSync(host.hooks.file, 'utf8')).hooks;
    for (const event of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop']) {
      assert.equal(groups[event].flatMap(group => group.hooks).length, 1);
    }
  }
  assert.equal(fs.readFileSync(settings, 'utf8'), '{"disabledSkills":["god"]}');
});

test('T3 with a single provider respects local scope and removes only that provider', async t => {
  const opts = sandbox(t);
  for (const [provider, directory] of [['codex', '.agents'], ['claude', '.claude']]) {
    const result = await run(['--t3', '--' + provider, '--local'], opts);
    assert.equal(result.code, 0, result.err);
    assert.equal(result.out.match(/9 skills/g)?.length, 1);
    assert.ok(fs.existsSync(path.join(opts.cwd, directory, 'skills/god/SKILL.md')));
  }
  const removed = await run(['--t3', '--codex', '--local', '--uninstall'], opts);
  assert.equal(removed.code, 0, removed.err);
  assert.equal(fs.existsSync(path.join(opts.cwd, '.agents/skills/god/SKILL.md')), false);
  assert.ok(fs.existsSync(path.join(opts.cwd, '.claude/skills/god/SKILL.md')));
  assert.equal(fs.existsSync(path.join(opts.cwd, '.t3')), false);
});

test('T3 rejects unknown provider options and validates both providers before writing', async t => {
  const opts = sandbox(t);
  for (const args of [['--t3', '--cluade'], ['--t3', '--all'], ['--t3', '--cursor'], ['--t3=other']]) {
    assert.equal((await run([...args, '--local'], opts)).code, 2);
    assert.deepEqual(fs.readdirSync(opts.cwd), []);
  }
  write(opts.cwd, '.codex/hooks.json', '{');
  const result = await run(['--t3', '--local'], opts);
  assert.equal(result.code, 2);
  assert.deepEqual(fs.readdirSync(opts.cwd), ['.codex']);
});
