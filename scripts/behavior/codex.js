// Live adapter for the behavioral comparison. Tests inject a launcher.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { extractUsage, shellQuote } = require('../ab-eval');
const { withCli } = require('../../lib/install');

const model = 'gpt-6.2-sol';
const effort = 'medium';

/** The skills whose text a case for `skill` receives. No agent is included. */
function skillsFor(skill) {
  return skill === 'god' ? ['godpowers', 'god-status', 'god-build', 'god'] : ['godpowers', skill];
}

function instructions(cli, skill, prompt) {
  const root = path.dirname(path.dirname(cli));
  const text = skillsFor(skill).map(name => fs.readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8'));
  const command = 'node ' + shellQuote(cli);
  return [
    'Work only in this disposable local project. No external services, other repositories or delegation.',
    'Use only the following Godpowers instructions and local CLI for this project. Apply each skill when relevant.',
    'Godpowers CLI: ' + command,
    withCli(text.join('\n'), command),
    'User request',
    '/' + skill + ' ' + prompt
  ].join('\n\n');
}

function parseEvents(stdout) {
  const commands = [];
  let answer = '';
  let completed = false;
  for (const line of stdout.split('\n').filter(Boolean)) {
    const { type, item } = JSON.parse(line);
    if (type === 'turn.failed' || type === 'error') throw new Error('Codex reported a failed run');
    if (type === 'turn.completed') completed = true;
    if (type !== 'item.completed') continue;
    if (item.type === 'agent_message' && (!item.phase || item.phase === 'final_answer')) answer = item.text;
    if (item.type === 'command_execution') {
      const { command, aggregated_output: output, exit_code: exit } = item;
      if (typeof command !== 'string' || typeof output !== 'string' || !Number.isInteger(exit)) {
        throw new Error('Incomplete command evidence');
      }
      commands.push({ command, output, exit });
    }
  }
  if (!completed || !answer.trim()) throw new Error('Incomplete Codex turn');
  return { answer, commands, usage: extractUsage(stdout) };
}

function runAgent(task, launch = spawnSync, signIn = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  // --ignore-user-config alone still loads the user's global AGENTS.md.
  // Expose only a link to the existing login, outside the writable project and HOME.
  const auth = path.resolve(signIn, 'auth.json');
  if (!fs.statSync(auth, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Live trials require a file-based ChatGPT sign-in for Codex');
  }
  const privateHome = fs.mkdtempSync(path.join(path.dirname(task.cwd), 'codex-'));
  try {
    fs.symlinkSync(auth, path.join(privateHome, 'auth.json'));
    return invoke(task, launch, privateHome);
  } finally {
    fs.rmSync(privateHome, { recursive: true, force: true });
  }
}

function invoke({ cwd, cli, env, skill, prompt }, launch, privateHome) {
  const childEnv = {
    PATH: env.PATH, HOME: env.HOME, GODPOWERS_HOME: env.GODPOWERS_HOME,
    CODEX_HOME: privateHome,
    TMPDIR: env.HOME, LANG: 'en_US.UTF-8', SHELL: process.env.SHELL
  };
  const input = instructions(cli, skill, prompt);
  const started = Date.now();
  const result = launch('codex', [
    'exec', '--json', '--ephemeral', '--ignore-user-config', '--enable', 'skip_host_skill_discovery',
    '--disable', 'hooks', '--disable', 'plugins', '--disable', 'apps', '--disable', 'multi_agent',
    '-m', model, '-c', 'model_reasoning_effort="' + effort + '"', '-c', 'forced_login_method="chatgpt"',
    '-c', 'model_auto_compact_token_limit=272000',
    '-s', 'workspace-write', '--add-dir', env.HOME, '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
    '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true', '-'
  ], { cwd, env: childEnv, input, encoding: 'utf8', timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Codex exited ' + (result.signal || result.status) + '. ' + (result.stderr || '').slice(-500));
  return { ...parseEvents(result.stdout), ms: Date.now() - started };
}

module.exports = { model, effort, skillsFor, parseEvents, runAgent };
