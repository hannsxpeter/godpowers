// Native Windows smoke check. Exercise the installed handlers and inspect
// the ACL inherited by the snapshot on the runner's real filesystem.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

assert.equal(process.platform, 'win32', 'Run this check on Windows');
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'godpowers & spaces '));
const bin = path.resolve(__dirname, '../bin/godpowers.js');
const options = { cwd, encoding: 'utf8', timeout: 30000 };
const cli = (...args) => execFileSync(process.execPath, [bin, ...args], options);

function checkAcl(file) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$acl = Get-Acl -LiteralPath $env:GP_ACL_FILE',
    '$rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])',
    '$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
    '$allowed = @($user, "S-1-5-18", "S-1-5-32-544")',
    'foreach ($rule in $rules) {',
    '  if ($rule.AccessControlType -eq "Allow" -and $rule.IdentityReference.Value -notin $allowed) {',
    '    throw "Unexpected access granted to $($rule.IdentityReference.Value)"',
    '  }',
    '}',
    'if (-not $rules.Count) { throw "No access rules found" }'
  ].join('\n');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { ...options, env: { ...process.env, GP_ACL_FILE: file } });
}

function invoke(hook, shell, input) {
  const opts = { ...options, input: JSON.stringify(input) };
  if (shell === 'argv') {
    return execFileSync(hook.command, hook.args.map(a => a.replace('${CLAUDE_PROJECT_DIR}', () => cwd)), opts);
  }
  if (shell === 'bash') {
    const bash = path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe');
    return execFileSync(bash, ['--noprofile', '--norc', '-c', hook.command], opts);
  }
  if (shell === 'powershell') {
    const encoded = Buffer.from(hook.command, 'utf16le').toString('base64');
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], opts);
  }
  return execFileSync(process.env.ComSpec, ['/d', '/s', '/c', '"' + hook.command + '"'],
    { ...opts, windowsVerbatimArguments: true });
}

// A hook intentionally keeps going on a failed Git read. In CI surface the
// failing command so a null baseline points to the underlying Windows error.
function diagnoseSnapshot(host) {
  const lib = path.join(cwd, host, 'godpowers/lib');
  const scratch = require(path.join(lib, 'private-temp.js')).makePrivateScratch(cwd);
  fs.rmdirSync(scratch);
  const { git } = require(path.join(lib, 'git.js'));
  for (const args of [
    ['rev-parse', '--path-format=absolute', '--show-toplevel', '--absolute-git-dir',
      '--git-path', 'index', '--git-path', 'objects', '--git-path', 'info/attributes',
      '--git-path', 'info/exclude', '--show-object-format'],
    ['ls-files', '--stage', '-z'], ['diff-files', '--name-only'], ['ls-files', '--others', '--exclude-standard']
  ]) {
    const result = git(cwd, args);
    if (!result.ok) throw new Error('Git ' + args[0] + ' failed: ' + result.stderr);
    if (args[0] === 'rev-parse') console.log('Windows Git paths', JSON.stringify(result.stdout));
  }
}

function exercise(host, settings, shell) {
  const hooks = require(path.join(cwd, host, 'godpowers/lib/hooks.js'));
  const id = 'native-' + shell;
  const run = (event, data) => invoke(settings.hooks[event][0].hooks[0], shell, { cwd, session_id: id, ...data });
  const session = hooks.sessionPath(cwd, id);
  const dir = path.dirname(session);
  const created = [dir, path.dirname(dir)].filter(folder => !fs.existsSync(folder));
  const state = path.join(cwd, '.godpowers/STATE.md');
  const original = fs.readFileSync(state, 'utf8');
  const code = path.join(cwd, 'change.js');
  assert.equal(fs.existsSync(session), false);
  let failure;
  try {
    const brief = run('SessionStart');
    assert.match(brief, /^Godpowers: native-check/);
    assert.doesNotMatch(brief, /could not save/i);
    const sessionData = hooks.readSession(cwd, id);
    if (!sessionData?.baseline) diagnoseSnapshot(host);
    assert.match(sessionData?.baseline?.fingerprint, /^[0-9a-f]{64}$/);
    checkAcl(dir);
    checkAcl(session);
    assert.equal(run('UserPromptSubmit').trim(), '');
    fs.writeFileSync(state, original.replace('- none', '- critical: missing checkbox'));
    const pre = JSON.parse(run('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git commit' } }));
    assert.equal(pre.hookSpecificOutput.permissionDecision, 'deny');
    fs.writeFileSync(state, original);
    fs.writeFileSync(code, 'const changed = true;\n');
    const stop = JSON.parse(run('Stop', host === '.codex' ? { turn_id: '1' } : {}));
    if (host === '.codex') assert.equal(stop.decision, 'block');
    else assert.equal(stop.hookSpecificOutput.hookEventName, 'Stop');
    const reason = host === '.codex' ? stop.reason : stop.hookSpecificOutput.additionalContext;
    assert.match(reason, /No run of the project check matches the current code/);
    assert.match(reason, /change\.js/);
    console.log(host, shell, 'all four hooks and private session ACL passed');
  } catch (error) {
    failure = error;
  } finally {
    const errors = failure ? [failure] : [];
    for (const cleanup of [
      () => fs.writeFileSync(state, original),
      () => fs.rmSync(code, { force: true }),
      () => fs.rmSync(session, { force: true }),
      ...created.map(folder => () => {
        try { fs.rmdirSync(folder); } catch (error) {
          if (error.code === 'ENOENT') return;
          if (error.code === 'ENOTEMPTY' && folder === dir) {
            throw new Error('Unexpected session files for the Windows fixture: ' + fs.readdirSync(dir).join(', '));
          }
          throw error;
        }
      })
    ]) {
      try { cleanup(); } catch (error) { errors.push(error); }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length) throw new AggregateError(errors, 'Windows hook check and cleanup errors');
  }
}

try {
  execFileSync('git', ['init', '-q'], options);
  cli('init', '--name', 'native-check', '--verify', 'node --version', '--no-agents-md');
  cli('--claude', '--codex', '--local');
  for (const [host, file] of [['.codex', 'hooks.json'], ['.claude', 'settings.json']]) {
    const settings = JSON.parse(fs.readFileSync(path.join(cwd, host, file), 'utf8'));
    for (const shell of host === '.codex' ? ['cmd', 'bash', 'powershell'] : ['argv']) {
      exercise(host, settings, shell);
    }
  }
  cli('--claude', '--codex', '--local', '--uninstall');
  for (const host of ['.claude', '.codex']) assert.equal(fs.existsSync(path.join(cwd, host, 'godpowers')), false);
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
