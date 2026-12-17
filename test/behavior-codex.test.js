const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runAgent, parseEvents } = require('../scripts/behavior/codex');

const item = data => ({ type: 'item.completed', item: data });
const message = item({ type: 'agent_message', phase: 'final_answer', text: 'Final result.' });
const completed = { type: 'turn.completed', usage: { input_tokens: 45, cached_input_tokens: 12, output_tokens: 5 } };
const lines = (...events) => events.map(event => JSON.stringify(event)).join('\n') + '\n';

test('record completed commands in order, the final message and reported usage', () => {
  const cmd = { type: 'command_execution', command: 'node run.js', exit_code: 1, aggregated_output: 'broken' };
  const result = parseEvents(lines(
    { type: 'item.started', item: cmd },
    item({ type: 'agent_message', phase: 'commentary', text: 'Investigating.' }),
    item(cmd), item({ ...cmd, exit_code: 0, aggregated_output: 'fixed' }), message, completed
  ));
  assert.equal(result.answer, 'Final result.');
  assert.deepEqual(result.commands, [
    { command: 'node run.js', output: 'broken', exit: 1 },
    { command: 'node run.js', output: 'fixed', exit: 0 }
  ]);
  assert.deepEqual([result.usage.input, result.usage.cacheRead, result.usage.output], [45, 12, 5]);
});

test('invalid or incomplete agent streams cannot become scored answers', () => {
  for (const stream of [
    '', lines(message), lines(completed), lines(message, { type: 'turn.failed' }, completed),
    lines(item({ type: 'agent_message', phase: 'commentary', text: 'Working' }), completed),
    lines(item({ type: 'command_execution' }), message, completed), 'broken\n' + lines(message, completed)
  ]) assert.throws(() => parseEvents(stream));
});

test('one signed-in, sandboxed invocation gets only the selected runtime and verbatim task', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-adapter-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, 'project');
  const cli = path.join(root, "arm's copy", 'bin', 'godpowers.js');
  const home = path.join(root, 'fixture-home');
  const signIn = path.join(root, 'personal');
  for (const dir of [cwd, home, signIn]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(signIn, 'auth.json'), 'fake');
  fs.writeFileSync(path.join(signIn, 'AGENTS.md'), 'Personal instructions');
  fs.writeFileSync(path.join(signIn, 'AGENTS.override.md'), 'Personal override');
  const env = { PATH: process.env.PATH, HOME: home, GODPOWERS_HOME: home, OPENAI_API_KEY: 'fake', CODEX_API_KEY: 'fake' };
  for (const name of ['godpowers', 'god-status', 'god-build', 'god']) {
    const dir = path.join(root, "arm's copy", 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), name + ' from fixture. npx -y @hxp-tools/godpowers@7 status');
  }
  const task = { cwd, cli, env, skill: 'god-status', prompt: 'What happened to $HOME?' };
  const homes = new Set();
  function fake(binary, args, options) {
    assert.equal(binary, 'codex');
    assert.deepEqual(args, [
      'exec', '--json', '--ephemeral', '--ignore-user-config', '--enable', 'skip_host_skill_discovery',
      '--disable', 'hooks', '--disable', 'plugins', '--disable', 'apps', '--disable', 'multi_agent',
      '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort="medium"', '-c', 'forced_login_method="chatgpt"',
      '-c', 'model_auto_compact_token_limit=272000',
      '-s', 'workspace-write', '--add-dir', home, '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
      '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true', '-'
    ]);
    const privateHome = options.env.CODEX_HOME;
    assert.equal(path.dirname(privateHome), root);
    assert.ok(![cwd, home, signIn].includes(privateHome));
    assert.deepEqual(fs.readdirSync(privateHome), ['auth.json']);
    assert.equal(fs.readlinkSync(path.join(privateHome, 'auth.json')), path.join(signIn, 'auth.json'));
    homes.add(privateHome);
    assert.equal(options.cwd, cwd);
    assert.ok(options.timeout > 0 && !options.shell);
    assert.ok(!options.env.OPENAI_API_KEY && !options.env.CODEX_API_KEY);
    assert.match(options.input, /god-status from fixture/);
    assert.doesNotMatch(options.input, /npx|god-build from fixture/);
    assert.ok(options.input.includes('/god-status ' + task.prompt));
    assert.match(options.input, /godpowers\.js/);
    return { status: 0, stdout: lines(message, completed) };
  }
  assert.equal(runAgent(task, fake, signIn).answer, 'Final result.');
  assert.throws(() => runAgent(task, (...args) => ({ ...fake(...args), status: 1 }), signIn), /exited 1/);
  assert.throws(() => runAgent(task, () => ({ error: new Error('timeout') }), signIn), /timeout/);
  assert.equal(homes.size, 2);
  for (const privateHome of homes) assert.equal(fs.existsSync(privateHome), false);
  assert.equal(fs.readFileSync(path.join(signIn, 'auth.json'), 'utf8'), 'fake');
  assert.throws(() => runAgent(task, fake, home), /sign-in/);
});
