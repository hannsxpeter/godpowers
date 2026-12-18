const test = require('node:test');
const assert = require('node:assert/strict');
const hooks = require('../lib/hooks');
const { git, v7Repo, write, stateText, isolateHookFiles } = require('./helpers');

test.beforeEach(isolateHookFiles);

function breakState(root) {
  write(root, '.godpowers/STATE.md', stateText({ risks: ['- critical: missing checkbox'] }));
}

test('Claude Code and Grok Build enforce the same commit check over JSON stdin', () => {
  const cwd = v7Repo();
  git(cwd, 'config', 'alias.save', 'commit');
  const check = event => hooks.runHook('pre-tool-use', JSON.stringify({ cwd, ...event })).stdout;
  const events = command => [
    { tool_name: 'Bash', tool_input: { command } },
    { toolName: 'run_terminal_command', toolInput: { command } },
    { toolName: 'Bash', toolInput: { command } }
  ];
  for (const event of events('git commit -m ok')) assert.equal(check(event), '');
  breakState(cwd);
  for (const command of ['git commit -m broken', 'git status && git save', 'git add file && git commit']) {
    for (const event of events(command)) {
      const output = JSON.parse(check(event)).hookSpecificOutput;
      assert.equal(output.hookEventName, 'PreToolUse');
      assert.equal(output.permissionDecision, 'deny');
      assert.match(output.permissionDecisionReason, /godpowers lint found 1 error/);
    }
  }
  for (const command of ['git status', 'git commit-tree', 'npm test']) {
    for (const event of events(command)) assert.equal(check(event), '');
  }
  assert.equal(check({ toolName: 'read_file', toolInput: { command: 'git commit' } }), '');
  assert.equal(check({ toolName: 'run_terminal_command', toolInput: {} }), '');
});

test('pre-tool-use recognizes commit aliases without executing them', () => {
  const cwd = v7Repo();
  git(cwd, 'config', 'alias.save', 'commit -m save');
  git(cwd, 'config', 'alias.summary', 'status -sb');
  const check = command => hooks.preToolUse({ cwd, tool_name: 'Bash', tool_input: { command } });
  assert.equal(check('git save'), null);
  breakState(cwd);
  assert.equal(check('git summary'), null);
  assert.equal(check('git unknown'), null);
  for (const command of ['git save', 'env GIT_EDITOR=true git save', 'git status && git save']) {
    assert.equal(check(command)?.json.hookSpecificOutput.permissionDecision, 'deny', command);
  }
});

test('Stop catches an unseen commit of invalid notes once per revision, even without code edits', () => {
  const cwd = v7Repo();
  const input = { cwd, session_id: 'wrapper', turn_id: 'turn' };
  hooks.sessionStart(input);
  breakState(cwd);
  assert.equal(hooks.stop(input), null);
  git(cwd, 'commit', '-qam', 'change only the project notes');
  const first = hooks.stop(input);
  assert.equal(first?.json.decision, 'block');
  assert.match(first.json.reason, /lint/);
  assert.equal(hooks.stop(input), null);
  git(cwd, 'commit', '--allow-empty', '-qm', 'next revision');
  assert.match(hooks.stop(input)?.json.reason, /lint/);
  write(cwd, '.godpowers/STATE.md', stateText());
  git(cwd, 'commit', '-qam', 'correct project notes');
  assert.equal(hooks.stop(input), null);
});
