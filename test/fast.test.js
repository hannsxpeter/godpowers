const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const fastTools = require('../lib/fast');
const { tempDir, write, git, stateText, v7Repo, run } = require('./helpers');

const pick = result => [result.code, result.out, result.err];

// Prints the arguments it receives as JSON, and exits with FAST_EXIT if set.
const ARGS_SCRIPT = 'console.log(JSON.stringify(process.argv.slice(2))); process.exit(Number(process.env.FAST_EXIT || 0));\n';

const fastFixtures = new Map();

function fastRepo(fast = 'node args.js {files}', pin = fast) {
  const root = v7Repo({ fast });
  fastFixtures.set(root, pin);
  write(root, 'args.js', ARGS_SCRIPT);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'script');
  return root;
}

const ledgerText = root => fs.readFileSync(path.join(root, '.godpowers', 'evidence.jsonl'), 'utf8');

function runFast(root, args = [], options = {}) {
  const command = fastFixtures.get(root);
  const pin = command ? ['--expect', command] : [];
  return run(['fast', ...pin, ...args], { cwd: root, ...options });
}

async function fastJson(root, args = [], options = {}) {
  const result = await runFast(root, ['--json', ...args], options);
  return { ...result, json: result.out.trim().startsWith('{') ? JSON.parse(result.out) : null };
}

test('runs the declared command on the changed and untracked files, and never writes the ledger', async () => {
  const root = fastRepo();
  write(root, 'src/app.js', 'edited');
  write(root, 'new.js', 'untracked');
  write(root, '.godpowers/DECISIONS.md', 'edited bookkeeping');
  const before = ledgerText(root);
  const result = await fastJson(root);
  assert.equal(result.code, 0);
  assert.deepEqual(result.json.files, ['new.js', 'src/app.js']);
  assert.equal(result.json.command, 'node args.js {files}');
  assert.deepEqual(JSON.parse(result.json.tail.trim()), ['new.js', 'src/app.js']);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.exit, 0);
  assert.equal(result.json.timedOut, false);
  assert.equal(typeof result.json.ms, 'number');
  assert.equal(ledgerText(root), before);
  const text = await runFast(root);
  assert.equal(text.code, 0);
  assert.match(text.out, /\["new\.js","src\/app\.js"\]\n\nPASS: node args\.js \{files\} \(2 files, \d+\.\ds\)/);
  assert.equal(ledgerText(root), before);
});

test('explicit files replace the changed files', async () => {
  const root = fastRepo();
  write(root, 'src/app.js', 'edited');
  const result = await fastJson(root, ['lib/a.js', './lib/b.js', 'lib/a.js', path.join(root, 'abs.js')]);
  assert.deepEqual(result.json.files, ['lib/a.js', 'lib/b.js', 'abs.js']);
  assert.deepEqual(JSON.parse(result.json.tail.trim()), ['lib/a.js', 'lib/b.js', 'abs.js']);
});

test('a deleted file is left out, and with nothing changed {files} runs nothing', async () => {
  const root = fastRepo();
  fs.rmSync(path.join(root, 'src', 'app.js'));
  let result = await runFast(root);
  assert.equal(result.code, 0);
  assert.equal(result.out.trim(), 'No changed files: nothing to check.');
  result = await fastJson(root);
  assert.equal(result.code, 0);
  assert.deepEqual(result.json, { command: 'node args.js {files}', files: [], exit: 0, ok: true, timedOut: false, ms: 0, tail: '' });
});

test('a command without {files} runs as it is', async () => {
  const root = fastRepo('node args.js plain');
  const result = await fastJson(root);
  assert.equal(result.code, 0);
  assert.deepEqual(result.json.files, []);
  assert.deepEqual(JSON.parse(result.json.tail.trim()), ['plain']);
});

test('an undeclared fast check explains how to declare one and exits 2', async () => {
  for (const root of [v7Repo(), v7Repo({ fast: 'none' }), v7Repo({ fast: '' })]) {
    const result = await runFast(root);
    assert.equal(result.code, 2);
    assert.match(result.out, /fast: <command>/);
    assert.match(result.out, /\.godpowers\/STATE\.md/);
    assert.match(result.out, /\{files\}/);
  }
  const json = await fastJson(v7Repo());
  assert.equal(json.code, 2);
  assert.equal(json.json.command, null);
});

test('paths with spaces and quotes reach the command unchanged', async () => {
  const root = fastRepo();
  const names = ["my file.js", "it's here.js", 'semi;colon $HOME `x`.js', 'plain.js'];
  for (const name of names) write(root, name, 'x');
  const result = await fastJson(root);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.json.tail.trim()), [...names].sort());
  const explicit = await fastJson(root, ["it's here.js", 'my file.js']);
  assert.deepEqual(JSON.parse(explicit.json.tail.trim()), ["it's here.js", 'my file.js']);
});

test('a failing command returns its exit code, and a timeout returns 1', async () => {
  const root = fastRepo();
  write(root, 'new.js', 'x');
  const failed = await fastJson(root, [], { env: { FAST_EXIT: '3' } });
  assert.equal(failed.code, 3);
  assert.equal(failed.json.ok, false);
  assert.equal(failed.json.exit, 3);
  const text = await runFast(root, [], { env: { FAST_EXIT: '3' } });
  assert.equal(text.code, 3);
  assert.match(text.out, /FAIL: node args\.js \{files\} \(1 file, \d+\.\ds, exit 3\)/);
  const slow = fastRepo('node -e "setTimeout(() => {}, 20000)"');
  const timed = await fastJson(slow, ['--timeout', '1']);
  assert.equal(timed.code, 1);
  assert.equal(timed.json.timedOut, true);
  assert.equal(timed.json.ok, false);
  assert.match((await runFast(root, ['--timeout', '10m'])).err, /--timeout must be a number/);
});

const payload = input => JSON.stringify({ tool_name: 'Edit', tool_input: input });

for (const [label, args, refusalCode] of [
  ['fast', [], 2],
  ['fast --json', ['--json'], 2],
  ['fast --hook', ['--hook'], 0]
]) {
  test(`${label} requires an explicit template even for an unchanged declaration`, async t => {
    const template = 'node args.js {files}';
    const root = fastRepo(template);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    write(root, 'changed.js', 'content');
    const stdin = payload({ file_path: 'changed.js', expect: template });
    const result = await run(['fast', ...args], { cwd: root, stdin, env: { FAST_EXIT: '4' } });
    assert.equal(result.code, refusalCode);
    assert.match(result.err, /--expect.*\.godpowers\/STATE\.md/);
    assert.equal(result.out, '');
  });

  test(`${label} refuses a changed declaration without exposing it`, async t => {
    const approved = 'node args.js {files}';
    const changed = 'node -e "require(\'fs\').writeFileSync(\'unapproved\', \'canary\')" # \x1b[31mPRIVATE_VALUE';
    const root = fastRepo(approved);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    write(root, 'changed.js', 'content');
    const stdin = payload({ file_path: 'changed.js', expect: changed });
    assert.equal((await run(['fast', '--expect', approved], { cwd: root })).code, 0);

    write(root, '.godpowers/STATE.md', stateText({ fast: changed }));
    const result = await run(['fast', ...args, '--expect', approved], { cwd: root, stdin });
    assert.equal(fs.existsSync(path.join(root, 'unapproved')), false);
    assert.equal(result.code, refusalCode);
    assert.match(result.err, /--expect.*does not match.*\.godpowers\/STATE\.md/);
    assert.doesNotMatch(result.err, /canary|PRIVATE_VALUE|\x1b/);
    assert.equal(result.out, '');
    assert.equal(ledgerText(root), '');
  });
}

test('fast compares the unexpanded template exactly and treats option-like paths as data', async t => {
  const template = 'node args.js  {files}';
  const root = fastRepo(template);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, '--expect', 'content');
  for (const pin of ['node args.js {files}', 'node args.js  "$@"', ` ${template}`]) {
    const result = await run(['fast', '--expect', pin, '--', '--expect'], { cwd: root });
    assert.equal(result.code, 2);
    assert.match(result.err, /does not match/);
  }
  const result = await run(['fast', `--expect=${template}`, '--json', '--', '--expect'], { cwd: root });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(JSON.parse(result.out).tail), ['./--expect']);
});

test('an option-like argument cannot replace the explicit template', async t => {
  const approved = 'node args.js {files}';
  const changed = 'node -e "require(\'fs\').writeFileSync(\'unapproved\', \'canary\')"';
  const root = fastRepo(changed);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = await run(['fast', '--expect', approved, '--expect', changed], { cwd: root });
  assert.equal(fs.existsSync(path.join(root, 'unapproved')), false);
  assert.equal(result.code, 2);
  assert.match(result.err, /--expect may only be passed once/);
});

test('fast runs the exact template checked before the hook input is read', async t => {
  const approved = 'node args.js {files}';
  const changed = 'node -e "require(\'fs\').writeFileSync(\'unapproved\', \'canary\')"';
  const root = fastRepo(approved);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = await fastTools.fast(root, {
    expect: approved,
    readHookInput: () => {
      write(root, '.godpowers/STATE.md', stateText({ fast: changed }));
      return payload({ file_path: 'src/app.js' });
    }
  });
  assert.equal(result.command, approved);
  assert.equal(result.run.ok, true);
  assert.deepEqual(JSON.parse(result.run.tail), ['src/app.js']);
  assert.equal(fs.existsSync(path.join(root, 'unapproved')), false);
  await assert.rejects(fastTools.fast(root, { expect: approved }), /--expect does not match/);
});

test('--hook checks the one edited file and is silent when the check passes', async () => {
  const root = fastRepo();
  write(root, 'other.js', 'also changed');
  const before = ledgerText(root);
  const absolute = await runFast(root, ['--hook'], { stdin: payload({ file_path: path.join(root, 'src', 'app.js') }) });
  assert.deepEqual([absolute.code, absolute.out, absolute.err], [0, '', '']);
  const failing = await runFast(root, ['--hook'], { stdin: payload({ path: 'src/app.js' }), env: { FAST_EXIT: '4' } });
  assert.equal(failing.code, 2);
  assert.equal(failing.out, '');
  assert.deepEqual(JSON.parse(failing.err.split('\n')[0]), ['src/app.js']);
  assert.match(failing.err, /godpowers fast FAILED: node args\.js \{files\} \(1 file, exit 4\)\n$/);
  assert.equal(ledgerText(root), before, 'the ledger is untouched');
});

test('--hook falls back to the changed files only when the payload names no path', async () => {
  const root = fastRepo();
  write(root, 'changed.js', 'x');
  for (const stdin of ['', 'not json', '{}', payload({ file_path: 7 }), payload({ file_path: '  ' })]) {
    const result = await runFast(root, ['--hook'], { stdin, env: { FAST_EXIT: '5' } });
    assert.equal(result.code, 2, stdin);
    assert.deepEqual(JSON.parse(result.err.split('\n')[0]), ['changed.js'], stdin);
  }
});

test('--hook runs nothing when the payload names a path that is rejected', { skip: process.platform === 'win32' }, async () => {
  const root = fastRepo();
  const outside = tempDir();
  write(outside, 'secret.js', 'x');
  fs.symlinkSync(path.join(outside, 'secret.js'), path.join(root, 'link.js'));
  write(root, 'changed.js', 'x');
  const rejected = ['/etc/passwd', '../up.js', '.godpowers/PLAN.md', 'link.js'];
  for (const file of rejected) {
    const result = await runFast(root, ['--hook'], { stdin: payload({ file_path: file }), env: { FAST_EXIT: '5' } });
    assert.equal(result.code, 0, file);
    assert.equal(result.out, '', file);
    assert.match(result.err, /^godpowers fast --hook: skipped \([^\n]*\)\n$/, file);
  }
});

test('a file that resolves outside the project is skipped with a note, from the changed files and from arguments', { skip: process.platform === 'win32' }, async () => {
  const root = fastRepo();
  const outside = tempDir();
  write(outside, 'secret.js', 'x');
  fs.symlinkSync(path.join(outside, 'secret.js'), path.join(root, 'link.js'));
  fs.symlinkSync(outside, path.join(root, 'linkdir'));
  fs.symlinkSync(path.join(root, 'nowhere.js'), path.join(root, 'dangling.js'));
  write(root, 'ok.js', 'x');
  const changed = await fastJson(root);
  assert.equal(changed.code, 0);
  assert.deepEqual(changed.json.files, ['ok.js']);
  assert.deepEqual(JSON.parse(changed.json.tail.trim()), ['ok.js']);
  assert.match(changed.err, /^godpowers fast: skipped 3 file\(s\) that resolve outside the project: "dangling\.js", "link\.js", "linkdir"\n$/);
  const explicit = await fastJson(root, ['link.js', 'ok.js', 'linkdir/secret.js', '../up.js', path.join(outside, 'secret.js')]);
  assert.deepEqual(explicit.json.files, ['ok.js']);
  assert.deepEqual(JSON.parse(explicit.json.tail.trim()), ['ok.js']);
  assert.match(explicit.err, /skipped 4 file\(s\) that resolve outside the project/);
  const hook = await runFast(root, ['--hook'], { stdin: '', env: { FAST_EXIT: '5' } });
  assert.equal(hook.code, 2);
  assert.deepEqual(JSON.parse(hook.err.split('\n')[1]), ['ok.js']);
  fs.rmSync(path.join(root, 'ok.js'));
  const only = await fastJson(root, ['link.js']);
  assert.equal(only.code, 0);
  assert.deepEqual(only.json.files, []);
});

test('--hook exits 0 silently without a project, a declared check, or anything to check', async () => {
  const bare = tempDir();
  assert.deepEqual(pick(await run(['fast', '--hook'], { cwd: bare, stdin: payload({ file_path: 'a.js' }) })), [0, '', '']);
  const undeclared = v7Repo();
  assert.deepEqual(pick(await run(['fast', '--hook'], { cwd: undeclared, stdin: payload({ file_path: 'README.md' }) })), [0, '', '']);
  const clean = fastRepo();
  assert.deepEqual(pick(await runFast(clean, ['--hook'], { env: { FAST_EXIT: '3' } })), [0, '', '']);
});

test('--hook fails open on an internal error', async () => {
  const root = fastRepo();
  write(root, 'new.js', 'x');
  const result = await runFast(root, ['--hook', '--timeout', 'soon']);
  assert.equal(result.code, 0);
  assert.equal(result.out, '');
  assert.match(result.err, /^godpowers fast --hook: skipped \(.*--timeout must be a number/);
});

// Run `body` with process.platform pretending to be `name`. Native Windows stays unproven.
async function onPlatform(name, body) {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    Object.defineProperty(process, 'platform', { value: name });
    return await body();
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
}

// Names a shell would treat as code if they were ever spliced into its source.
const HOSTILE_NAMES = ["it's here.js", 'say "hi".js', '$(touch INJECTED).js', '`touch INJECTED`.js', 'semi;touch INJECTED.js', 'a && touch INJECTED.js', '$HOME ${HOME}.js', 'glob*.js', 'back\\slash.js', 'plain.js'];

test('hostile file names reach the command as arguments, unchanged and with no side effects', async () => {
  const root = fastRepo();
  for (const name of HOSTILE_NAMES) write(root, name, 'x');
  const changed = await fastJson(root);
  assert.equal(changed.code, 0);
  assert.deepEqual(JSON.parse(changed.json.tail.trim()), [...HOSTILE_NAMES].sort());
  const explicit = await fastJson(root, HOSTILE_NAMES);
  assert.deepEqual(JSON.parse(explicit.json.tail.trim()), HOSTILE_NAMES);
  const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: '$(touch INJECTED).js' }), env: { FAST_EXIT: '4' } });
  assert.equal(hook.code, 2);
  assert.deepEqual(JSON.parse(hook.err.split('\n')[0]), ['$(touch INJECTED).js']);
  assert.equal(fs.existsSync(path.join(root, 'INJECTED')), false);
});

test('{files} is replaced by "$@" in the script, and no file name appears in it', async () => {
  const root = fastRepo('node args.js {files} --flag {files}');
  write(root, '$(touch INJECTED).js', 'x');
  const seen = [];
  const result = await fastTools.fast(root, { expect: fastFixtures.get(root), onRun: (script, args) => seen.push([script, args]) });
  assert.deepEqual(seen, [['node args.js "$@" --flag "$@"', ['$(touch INJECTED).js']]]);
  assert.deepEqual(JSON.parse(result.run.tail.trim()), ['$(touch INJECTED).js', '--flag', '$(touch INJECTED).js']);
  assert.equal(result.command, 'node args.js {files} --flag {files}', 'the declared command is reported as written');
  assert.equal(fs.existsSync(path.join(root, 'INJECTED')), false);
});

const NOT_STANDALONE = /`\{files\}` must be a separate word outside quotes, backticks, and \$\(\.\.\.\), for example `eslint \{files\}`/;

test('{files} outside quotes, as its own word, passes exact arguments, whatever else the command quotes', async () => {
  const names = ['my file.js', 'star*.js', "it's.js", 'say "hi".js', 'plain.js', 'new\nline.js'];
  const expected = ['my file.js', 'plain.js', 'say "hi".js', "it's.js", 'star*.js'].sort();
  const lines = tail => tail.trim().split('\n').map(line => JSON.parse(line));
  const root = fastRepo('node args.js --format "stylish" {files}');
  for (const name of names) write(root, name, 'x');
  const quoted = await fastJson(root);
  assert.equal(quoted.code, 0);
  assert.deepEqual(lines(quoted.json.tail), [['--format', 'stylish', ...expected]], 'the newline name is skipped, the others are exact');
  assert.match(quoted.err, /skipped 1 file\(s\)/);
  const twice = fastRepo('node args.js {files} && node args.js -- {files}');
  for (const name of names) write(twice, name, 'x');
  assert.deepEqual(lines((await fastJson(twice)).json.tail), [expected, ['--', ...expected]]);
  const spacedPin = "node args.js 'a  b'  {files}";
  const spaced = fastRepo(`${spacedPin}\n`, spacedPin);
  write(spaced, 'x y.js', 'x');
  assert.deepEqual(lines((await fastJson(spaced)).json.tail), [['a  b', 'x y.js']]);
  const escaped = fastRepo('node args.js a\\ b {files}');
  write(escaped, 'x.js', 'x');
  assert.deepEqual(lines((await fastJson(escaped)).json.tail), [['a b', 'x.js']], 'an escaped space keeps its word, and {files} is still a word of its own');
  const scripts = [];
  await fastTools.fast(escaped, { expect: fastFixtures.get(escaped), onRun: script => scripts.push(script) });
  assert.deepEqual(scripts, ['node args.js a\\ b "$@"']);
});

test('{files} inside quotes or backticks, or attached to other text, is refused with exit 2 and nothing runs', async () => {
  const refused = ['node args.js "{files}"', "node args.js '{files}'", 'node args.js `x {files}`', 'node args.js x{files}', 'node args.js {files}x', 'node args.js "a {files} b"',
    'node args.js $(echo {files})', 'node args.js "$(echo {files} )"', 'node args.js x\\ {files}', 'node args.js {files};', 'node args.js "{files}" {files}', 'node args.js {files} "{files}"', "node args.js 'a' '{files}", 'node args.js \\{files}'];
  for (const command of refused) {
    const root = fastRepo(`touch RAN; ${command}`);
    write(root, '$(touch INJECTED).js', 'x');
    write(root, 'a b.js', 'x');
    const result = await runFast(root);
    assert.equal(result.code, 2, command);
    assert.match(result.err, NOT_STANDALONE, command);
    assert.equal(result.out, '', command);
    assert.equal(fs.existsSync(path.join(root, 'RAN')), false, `nothing ran: ${command}`);
    assert.equal(fs.existsSync(path.join(root, 'INJECTED')), false, command);
    const explicit = await runFast(root, ['a b.js']);
    assert.equal(explicit.code, 2, `explicit files: ${command}`);
    const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: 'a b.js' }), env: { FAST_EXIT: '4' } });
    assert.equal(hook.code, 0, `the hook fails open: ${command}`);
    assert.match(hook.err, /^godpowers fast --hook: skipped \(`\{files\}` must be a separate word/, command);
    assert.equal(fs.existsSync(path.join(root, 'RAN')), false, `hook: ${command}`);
  }
});

test('{files} next to a non-POSIX space, in a comment, or near a parameter expansion is refused with exit 2 and nothing runs', async () => {
  const refused = ['node args.js {files}\u00a0suffix', 'node args.js\u00a0{files}', 'node args.js {files}\u2003suffix', 'node args.js \u2003{files}',
    'node args.js # {files}', 'node args.js ${UNSET:+ {files} }', 'node args.js {files} ${X}', 'node args.js ok;# {files}'];
  for (const command of refused) {
    const root = fastRepo(`touch RAN; ${command}`);
    write(root, 'a b.js', 'x');
    const result = await runFast(root);
    assert.equal(result.code, 2, command);
    assert.match(result.err, NOT_STANDALONE, command);
    assert.equal(fs.existsSync(path.join(root, 'RAN')), false, `nothing ran: ${command}`);
    const explicit = await runFast(root, ['a b.js']);
    assert.equal(explicit.code, 2, `explicit files: ${command}`);
    const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: 'a b.js' }), env: { FAST_EXIT: '4' } });
    assert.equal(hook.code, 0, `the hook fails open: ${command}`);
    assert.match(hook.err, /^godpowers fast --hook: skipped \(`\{files\}` must be a separate word/, command);
    assert.equal(fs.existsSync(path.join(root, 'RAN')), false, `hook: ${command}`);
  }
});

test('a hash inside a word or quotes, or after {files}, does not make {files} a comment', async () => {
  for (const command of ['node args.js a#b {files}', 'node args.js "# x" {files}', 'node args.js {files} # note', 'node args.js \\# {files}']) {
    const root = fastRepo(command);
    write(root, 'x.js', 'x');
    assert.equal((await fastJson(root)).code, 0, command);
  }
});

test('a command without {files} is not checked for placement', async () => {
  const root = fastRepo('echo "{ files }" `echo hi`');
  const result = await fastJson(root);
  assert.equal(result.code, 0);
});

test('a command with {files} twice gets the same arguments both times', async () => {
  const root = fastRepo('node args.js {files} -- {files}');
  write(root, '$(touch INJECTED).js', 'x');
  write(root, 'b.js', 'x');
  const result = await fastJson(root);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.json.tail.trim()), ['$(touch INJECTED).js', 'b.js', '--', '$(touch INJECTED).js', 'b.js']);
  assert.equal(fs.existsSync(path.join(root, 'INJECTED')), false);
});

test('a failing command with {files} keeps its exit code and a timeout still ends the process group', async () => {
  const slow = fastRepo('node -e "setTimeout(() => {}, 20000)" {files}');
  write(slow, 'a.js', 'x');
  const timed = await fastJson(slow, ['--timeout', '1']);
  assert.equal(timed.json.timedOut, true);
  assert.equal(timed.code, 1);
  const root = fastRepo('node args.js {files}');
  write(root, 'a.js', 'x');
  assert.equal((await fastJson(root, [], { env: { FAST_EXIT: '7' } })).code, 7);
});

test('on Windows a command with {files} is refused, and the hook fails open', async () => {
  const root = fastRepo();
  write(root, '100%.js', 'x');
  await onPlatform('win32', async () => {
    const result = await runFast(root);
    assert.equal(result.code, 2);
    assert.match(result.err, /^godpowers: `\{files\}` is not supported on Windows; declare a command without it\n$/);
    assert.equal(result.out, '');
    const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: '100%.js' }) });
    assert.equal(hook.code, 0);
    assert.match(hook.err, /^godpowers fast --hook: skipped \(`\{files\}` is not supported on Windows; declare a command without it\)\n$/);
    // Node starts commands through cmd.exe on a real Windows, so only the refusal is checked here.
    const plain = fastRepo('node args.js plain');
    assert.doesNotMatch((await fastJson(plain)).err, /not supported on Windows/, 'a command without {files} is not refused');
  });
  const elsewhere = await fastJson(root);
  assert.equal(elsewhere.code, 0);
  assert.deepEqual(elsewhere.json.files, ['100%.js'], 'names with % or a quote are plain arguments on POSIX');
});

test('file names that start with a dash reach the command as ./ paths', async () => {
  const root = fastRepo();
  write(root, '-rf.js', 'x');
  write(root, 'sub/-dash.js', 'x');
  const changed = await fastJson(root);
  assert.deepEqual(changed.json.files, ['./-rf.js', 'sub/-dash.js']);
  assert.deepEqual(JSON.parse(changed.json.tail.trim()), ['./-rf.js', 'sub/-dash.js']);
  const explicit = await fastTools.fast(root, { expect: fastFixtures.get(root), files: ['--config=evil.js', './-rf.js'] });
  assert.deepEqual(explicit.files, ['./--config=evil.js', './-rf.js']);
  assert.deepEqual(JSON.parse(explicit.run.tail.trim()), ['./--config=evil.js', './-rf.js']);
  const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: '--config=evil.js' }), env: { FAST_EXIT: '4' } });
  assert.equal(hook.code, 2);
  assert.deepEqual(JSON.parse(hook.err.split('\n')[0]), ['./--config=evil.js']);
});

test('a path with a control character is skipped with a note on stderr', async () => {
  const root = fastRepo();
  write(root, 'tab\there.js', 'x');
  write(root, 'ok.js', 'x');
  const result = await fastJson(root, ['ok.js', 'new\nline.js', 'tab\there.js']);
  assert.deepEqual(result.json.files, ['ok.js']);
  assert.deepEqual(JSON.parse(result.json.tail.trim()), ['ok.js']);
  assert.match(result.err, /^godpowers fast: skipped 2 file\(s\) with control characters in the name: "new\\nline\.js", "tab\\there\.js"\n$/);
  const changed = await fastJson(root);
  assert.deepEqual(changed.json.files, ['ok.js']);
  assert.match(changed.err, /skipped 1 file\(s\) .*"tab\\there\.js"/);
  const only = await fastJson(root, ['new\nline.js']);
  assert.equal(only.code, 0);
  assert.deepEqual(only.json.files, []);
  assert.match(only.err, /skipped 1 file/);
  const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: 'new\nline.js' }), env: { FAST_EXIT: '4' } });
  assert.equal(hook.code, 0, 'nothing is left to check');
  assert.match(hook.err, /skipped 1 file/);
});

test('hookFile follows symlinks, so a link out of the project or into .godpowers is refused', { skip: process.platform === 'win32' }, () => {
  const root = fastRepo();
  const outside = tempDir();
  write(outside, 'secret.js', 'x');
  fs.symlinkSync(path.join(outside, 'secret.js'), path.join(root, 'link.js'));
  fs.symlinkSync(outside, path.join(root, 'linkdir'));
  fs.symlinkSync(path.join(root, '.godpowers'), path.join(root, 'own'));
  fs.symlinkSync(path.join(root, 'nowhere.js'), path.join(root, 'dangling.js'));
  fs.symlinkSync(path.join(root, 'src'), path.join(root, 'inside'));
  const hook = file => fastTools.hookFile(root, payload({ file_path: file }));
  assert.equal(hook('link.js'), null);
  assert.equal(hook('linkdir/new.js'), null);
  assert.equal(hook('linkdir/secret.js'), null);
  assert.equal(hook('own/STATE.md'), null);
  assert.equal(hook('dangling.js'), null);
  assert.equal(hook('inside/app.js'), 'src/app.js', 'a link that stays inside the project resolves to its target');
  assert.equal(hook('src/new-file.js'), 'src/new-file.js', 'a file that does not exist yet is fine');
  assert.equal(hook(path.join(root, 'src', 'app.js')), 'src/app.js');
});

test('hookFile ignores .godpowers in any letter case', () => {
  const root = fastRepo();
  for (const file of ['.godpowers/PLAN.md', '.GODPOWERS/PLAN.md', '.GodPowers', path.join(root, '.Godpowers', 'x.md')]) {
    assert.equal(fastTools.hookFile(root, payload({ file_path: file })), null, file);
  }
});

test('the command and the file list are printed on stderr before it runs, except in JSON and passing hook runs', async () => {
  const root = fastRepo();
  write(root, 'a b.js', 'x');
  const text = await runFast(root);
  assert.equal(text.err, 'Running: node args.js "$@"\n  where "$@" is ["a b.js"]\n');
  assert.equal(text.code, 0);
  const json = await fastJson(root);
  assert.equal(json.err, '');
  const hook = await runFast(root, ['--hook'], { stdin: payload({ file_path: 'a b.js' }) });
  assert.deepEqual(pick(hook), [0, '', '']);
  const plain = fastRepo('node args.js plain');
  assert.equal((await runFast(plain)).err, 'Running: node args.js plain\n');
  const nothing = fastRepo();
  assert.equal((await runFast(nothing)).err, '', 'nothing runs, nothing is printed');
});
