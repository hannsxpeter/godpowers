const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { nodeCommand } = require('../lib/paths');
const install = require('../lib/install');
const { tempDir, write } = require('./helpers');

test('Windows commands preserve spaces and refuse shell expansion before installation', t => {
  const base = tempDir();
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    assert.equal(nodeCommand('C:\\Ada & Bob\\cli.js'), 'node "C:/Ada & Bob/cli.js"');
    for (const name of ['%TEMP%', '!name!', '$name', 'a`b']) {
      const target = path.join(base, name);
      fs.mkdirSync(target);
      assert.throws(() => install.prepareRuntime('codex', { base: target, local: true }), /Windows.*path/);
      assert.deepEqual(fs.readdirSync(target), []);
    }
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
});

test('Claude Code upgrades and removes all four previous shell hooks without touching other handlers', t => {
  const base = tempDir();
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const old = {};
  const other = { type: 'command', command: 'node "user-owned.js"' };
  const events = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop'];
  const actions = ['session-start', 'user-prompt-submit', 'pre-tool-use', 'stop'];
  events.forEach((event, i) => {
    const script = '${CLAUDE_PROJECT_DIR}/.claude/godpowers/bin/godpowers.js';
    old[event] = [{ hooks: [other, { type: 'command', command: `node "${script}" hook ${actions[i]}` }] }];
  });
  const file = '.claude/settings.json';
  write(base, file, JSON.stringify({ hooks: old }));
  const read = () => JSON.parse(fs.readFileSync(path.join(base, file), 'utf8')).hooks;
  const opts = { base, local: true, srcDir: path.join(__dirname, '..') };
  install.install('claude', opts);
  install.install('claude', opts);
  const updated = read();
  events.forEach((event, i) => {
    const hooks = updated[event].flatMap(group => group.hooks);
    assert.equal(hooks.length, 2);
    assert.deepEqual(hooks[0], other);
    assert.equal(hooks[1].command, 'node');
    assert.deepEqual(hooks[1].args, ['${CLAUDE_PROJECT_DIR}/.claude/godpowers/bin/godpowers.js', 'hook', actions[i]]);
  });
  install.uninstall('claude', opts);
  for (const event of events) assert.deepEqual(read()[event], [{ hooks: [other] }]);
});
