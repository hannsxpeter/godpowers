/**
 * Install and uninstall Godpowers for a host.
 *
 * An install:
 *   1. removes every Godpowers 6 leftover (old skills, agents, data dirs,
 *      version files, and hook scripts),
 *   2. copies the skills and agents,
 *   3. for Claude Code and Codex, copies the CLI runtime and registers the
 *      command hooks (settings.json for Claude Code, hooks.json for Codex).
 *
 * Only entries Godpowers owns are touched: skills and agents named `god`,
 * `god-*`, or `godpowers`, and hook commands that run `godpowers.js hook`.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { resolveRuntime } = require('./runtimes');
const frontmatter = require('./frontmatter');
const { NPX_SPEC, nodeCommand } = require('./paths');

const LEGACY_DATA_DIRS = [
  'godpowers-templates',
  'godpowers-references',
  'godpowers-workflows',
  'godpowers-schema',
  'godpowers-routing',
  'godpowers-runtime'
];
const LEGACY_FILES = ['GODPOWERS_VERSION', 'GODPOWERS_PROFILE'];
const LEGACY_HOOKS = [
  ['session-start.sh', 'Godpowers SessionStart Hook'],
  ['pre-tool-use.sh', 'Godpowers PreToolUse advisory hook']
];
const HOOK_SCRIPT = 'godpowers/bin/godpowers.js';
const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'Stop', 'PreToolUse'];
const HOOK_ACTIONS = ['session-start', 'user-prompt-submit', 'stop', 'pre-tool-use'];
const OWN_HOOK_RE = /godpowers\.js"?\s+hook\s+(session-start|user-prompt-submit|stop|pre-tool-use)\b/;

function isOwnName(name) {
  const base = name.replace(/\.(md|toml)$/, '');
  return base === 'god' || base === 'godpowers' || base.startsWith('god-');
}

function listSkills(srcDir) {
  const dir = path.join(srcDir, 'skills');
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'SKILL.md')))
    .map(entry => entry.name)
    .sort();
}

function listAgents(srcDir) {
  return fs.readdirSync(path.join(srcDir, 'agents')).filter(file => file.endsWith('.md')).sort();
}

/** Remove Godpowers-owned entries from a skills or agents directory. */
function pruneOwned(dir) {
  let removed = 0;
  if (!fs.existsSync(dir)) return removed;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!isOwnName(entry.name)) continue;
    fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
    removed++;
  }
  return removed;
}

function removeLegacy(runtime) {
  const removed = [];
  for (const name of [...LEGACY_DATA_DIRS, ...LEGACY_FILES]) {
    const target = path.join(runtime.homeDir, name);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { recursive: true, force: true });
      removed.push(target);
    }
  }
  for (const dir of runtime.legacySkillDirs) {
    if (pruneOwned(dir)) removed.push(`${dir}/god*`);
  }
  if (runtime.hooks === 'claude') {
    for (const [file, marker] of LEGACY_HOOKS) {
      const target = path.join(runtime.homeDir, 'hooks', file);
      if (fs.existsSync(target) && fs.readFileSync(target, 'utf8').includes(marker)) {
        fs.rmSync(target);
        removed.push(target);
      }
    }
  }
  return removed;
}

// A JSON string literal is also a valid TOML basic string.
function tomlString(value) {
  return JSON.stringify(String(value || ''));
}

function codexAgentToml(source) {
  const doc = frontmatter.parse(source);
  return [
    `name = ${tomlString(doc.data.name)}`,
    `description = ${tomlString(doc.data.description)}`,
    `developer_instructions = ${tomlString(doc.body.trim())}`,
    ''
  ].join('\n');
}

/**
 * The command installed instructions use to run the CLI. Hosts that get the
 * runtime copy point at it, so agents run the same version as the hooks and
 * need no network (Codex's sandbox blocks it by default). Other hosts keep
 * `NPX_SPEC`.
 */
function installedCli(runtime, { local = false } = {}) {
  if (!runtime.hooks) return null;
  const script = local ? `${runtime.home}/${HOOK_SCRIPT}` : path.join(runtime.homeDir, HOOK_SCRIPT);
  return nodeCommand(script);
}

function withCli(text, cli) {
  return cli ? text.split(NPX_SPEC).join(cli) : text;
}

// Codex reads optional UI metadata from <skill>/agents/openai.yaml; no other host does.
function copySkillMetadata(srcDir, runtime, name, cli) {
  if (runtime.key !== 'codex') return;
  const source = path.join(srcDir, 'skills', name, 'agents', 'openai.yaml');
  if (!fs.existsSync(source)) return;
  const dest = path.join(runtime.skillsDir, name, 'agents');
  fs.mkdirSync(dest, { mode: 0o755 });
  fs.writeFileSync(path.join(dest, 'openai.yaml'), withCli(fs.readFileSync(source, 'utf8'), cli), { flag: 'wx', mode: 0o644 });
}

// Claude's argument hint is outside Codex's supported skill frontmatter.
function codexSkill(text) {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, header =>
    header.replace(/^argument-hint:[^\r\n]*\r?\n/gm, ''));
}

function copySkills(srcDir, runtime, cli) {
  fs.mkdirSync(runtime.skillsDir, { recursive: true, mode: 0o755 });
  pruneOwned(runtime.skillsDir);
  const names = listSkills(srcDir);
  for (const name of names) {
    const source = fs.readFileSync(path.join(srcDir, 'skills', name, 'SKILL.md'), 'utf8');
    const text = withCli(runtime.key === 'codex' ? codexSkill(source) : source, cli);
    if (runtime.skillLayout === 'dir') {
      fs.mkdirSync(path.join(runtime.skillsDir, name), { mode: 0o755 });
      fs.writeFileSync(path.join(runtime.skillsDir, name, 'SKILL.md'), text, { flag: 'wx', mode: 0o644 });
      copySkillMetadata(srcDir, runtime, name, cli);
    } else {
      fs.writeFileSync(path.join(runtime.skillsDir, `${name}.md`), text, { flag: 'wx', mode: 0o644 });
    }
  }
  return names;
}

function copyAgents(srcDir, runtime, cli) {
  fs.mkdirSync(runtime.agentsDir, { recursive: true, mode: 0o755 });
  pruneOwned(runtime.agentsDir);
  const files = listAgents(srcDir);
  for (const file of files) {
    const text = withCli(fs.readFileSync(path.join(srcDir, 'agents', file), 'utf8'), cli);
    if (runtime.agentFormat === 'toml') {
      fs.writeFileSync(path.join(runtime.agentsDir, file.replace(/\.md$/, '.toml')), codexAgentToml(text), { flag: 'wx', mode: 0o644 });
    } else {
      fs.writeFileSync(path.join(runtime.agentsDir, file), text, { flag: 'wx', mode: 0o644 });
    }
  }
  return files.map(file => file.replace(/\.md$/, ''));
}

// The runtime copy carries the skill and agent sources too, because `doctor`
// and `budget` read them from wherever the CLI runs.
const RUNTIME_DIRS = ['bin', 'lib', 'skills', 'agents'];

// Plain files only (these folders hold no symlinks); fs.cpSync is still
// experimental on Node 18.
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true, mode: 0o755 });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else if (entry.isFile()) copyRuntimeFile(from, to);
  }
}

function copyRuntimeFile(from, to) {
  fs.copyFileSync(from, to);
  fs.chmodSync(to, 0o644 & ~process.umask());
}

const STAGING_PREFIX = '.godpowers-new-';

/** Remove staging folders that a killed install left beside the runtime copy. */
function sweepStaging(parent) {
  if (!fs.existsSync(parent)) return;
  for (const name of fs.readdirSync(parent)) {
    if (name.startsWith(STAGING_PREFIX)) fs.rmSync(path.join(parent, name), { recursive: true, force: true });
  }
}

/**
 * Build the new copy in a staging folder beside the old one, move the old one
 * aside, and rename the new one in, moving the old one back if that fails.
 * The source may be the installed copy itself (a reinstall from it, under any
 * spelling of its path), and a failed install must never leave the hooks
 * pointing at a missing or half-empty folder.
 */
function copyRuntime(srcDir, runtime) {
  const parent = path.dirname(runtime.runtimeDir);
  fs.mkdirSync(parent, { recursive: true });
  sweepStaging(parent);
  const staging = fs.mkdtempSync(path.join(parent, STAGING_PREFIX));
  const next = path.join(staging, 'godpowers');
  const previous = path.join(staging, 'previous');
  try {
    for (const dir of RUNTIME_DIRS) copyDir(path.join(srcDir, dir), path.join(next, dir));
    copyRuntimeFile(path.join(srcDir, 'package.json'), path.join(next, 'package.json'));
    fs.chmodSync(path.join(next, 'bin', 'godpowers.js'), 0o755 & ~process.umask());
    // Tells the CLI it is an installed copy, so it names itself by path (lib/paths.js).
    fs.writeFileSync(path.join(next, '.godpowers-runtime'), `${runtime.key}\n`, { mode: 0o644 });
    // A symlinked runtime folder moves aside as the link itself, so what it
    // points at is never touched.
    let moved = false;
    try {
      fs.renameSync(runtime.runtimeDir, previous);
      moved = true;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    try {
      fs.renameSync(next, runtime.runtimeDir);
    } catch (error) {
      if (moved) fs.renameSync(previous, runtime.runtimeDir);
      throw error;
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/** The command fields for one hook event. */
function hookInvocation(runtime, event, { local = false } = {}) {
  if (local && runtime.hooks === 'claude') {
    // Claude substitutes the project root before spawning the command. Keep
    // that value in an argument vector so it is never parsed by a shell.
    return { command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${runtime.home}/${HOOK_SCRIPT}`, 'hook', event] };
  }
  const script = path.join(runtime.homeDir, HOOK_SCRIPT);
  return { command: `${nodeCommand(script)} hook ${event}` };
}

/** Hook groups keyed by event, in the shared Claude Code and Codex schema. */
function hookGroups(runtime, opts = {}) {
  const handler = (event, timeout, extra = {}) => ({ type: 'command', ...extra, ...hookInvocation(runtime, event, opts), timeout });
  return {
    SessionStart: [{ hooks: [handler('session-start', 20)] }],
    UserPromptSubmit: [{ hooks: [handler('user-prompt-submit', 3)] }],
    Stop: [{ hooks: [handler('stop', 120)] }],
    PreToolUse: [{
      matcher: runtime.hooks === 'codex' ? '^Bash$' : 'Bash',
      hooks: [handler('pre-tool-use', 60, runtime.hooks === 'claude' ? { if: 'Bash(git *)' } : {})]
    }]
  };
}

function isOwnHook(hook) {
  if (!hook || typeof hook.command !== 'string') return false;
  if (Array.isArray(hook.args)) {
    const [script, action, event] = hook.args;
    return hook.command === 'node' && hook.args.length === 3
      && script === `\${CLAUDE_PROJECT_DIR}/.claude/${HOOK_SCRIPT}`
      && action === 'hook' && HOOK_ACTIONS.includes(event);
  }
  return OWN_HOOK_RE.test(hook.command);
}

/**
 * A registration of a 6.x hook script that no longer exists. 6.x never wrote
 * settings.json, so such an entry was added by hand; it is only dropped once
 * the script it runs is gone, never while the user's own script is present.
 */
function isDanglingLegacyHook(hook, homeDir) {
  if (!hook || typeof hook.command !== 'string' || !homeDir) return false;
  return LEGACY_HOOKS.some(([file]) => hook.command.includes(`hooks/${file}`) && !fs.existsSync(path.join(homeDir, 'hooks', file)));
}

/** Return a copy of a hooks object with every Godpowers-owned handler removed. */
function withoutOwnHooks(hooks, homeDir) {
  const result = {};
  for (const [event, groups] of Object.entries(hooks || {})) {
    if (!Array.isArray(groups)) {
      result[event] = groups;
      continue;
    }
    const drop = h => isOwnHook(h) || isDanglingLegacyHook(h, homeDir);
    const kept = groups
      .map(group => (group && Array.isArray(group.hooks) ? { ...group, hooks: group.hooks.filter(h => !drop(h)) } : group))
      .filter(group => !(group && Array.isArray(group.hooks) && group.hooks.length === 0));
    if (kept.length) result[event] = kept;
  }
  return result;
}

function hooksFile(runtime) {
  if (runtime.hooks === 'claude') return path.join(runtime.homeDir, 'settings.json');
  if (runtime.hooks === 'codex') return path.join(runtime.homeDir, 'hooks.json');
  return null;
}

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Read a settings or hooks file, refusing shapes Godpowers would have to overwrite. */
function readHooksFile(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8');
  if (!text.trim()) return {};
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}); fix it before installing hooks`);
  }
  if (!isPlainObject(data)) throw new Error(`${file} must contain a JSON object`);
  if (data.hooks !== undefined && !isPlainObject(data.hooks)) throw new Error(`${file}: "hooks" must be an object`);
  for (const event of HOOK_EVENTS) {
    const groups = data.hooks && data.hooks[event];
    if (groups !== undefined && !Array.isArray(groups)) throw new Error(`${file}: "hooks.${event}" must be an array`);
  }
  return data;
}

/**
 * Keep the settings file's permissions and honor global settings symlinks.
 * The temp file is created exclusively beside the destination.
 */
function writeJson(file, data, { local = false } = {}) {
  const target = !local && fs.existsSync(file) ? fs.realpathSync(file) : file;
  const mode = fs.existsSync(target) ? fs.statSync(target).mode & 0o777 : 0o600;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.godpowers-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const fd = fs.openSync(tmp, 'wx', mode);
  try {
    try {
      fs.writeSync(fd, `${JSON.stringify(data, null, 2)}\n`);
      fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, target);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

function registerHooks(runtime, opts = {}) {
  const file = hooksFile(runtime);
  if (!file) return null;
  const data = readHooksFile(file);
  const hooks = withoutOwnHooks(data.hooks, runtime.homeDir);
  const groups = hookGroups(runtime, opts);
  for (const event of HOOK_EVENTS) hooks[event] = [...(hooks[event] || []), ...groups[event]];
  writeJson(file, { ...data, hooks }, opts);
  return file;
}

function unregisterHooks(runtime, opts = {}) {
  const file = hooksFile(runtime);
  if (!file || !fs.existsSync(file)) return null;
  const data = readHooksFile(file);
  const hooks = withoutOwnHooks(data.hooks, runtime.homeDir);
  const next = { ...data };
  if (Object.keys(hooks).length) next.hooks = hooks;
  else delete next.hooks;
  if (JSON.stringify(next) === JSON.stringify(data)) return null;
  writeJson(file, next, opts);
  return file;
}

// Local installs never traverse links beneath the selected project directory.
function validateLocalPath(base, target, file = false) {
  const parts = path.relative(base, target).split(path.sep);
  let component = base;
  for (const [index, part] of parts.entries()) {
    component = path.join(component, part);
    const stat = fs.lstatSync(component, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isSymbolicLink()) {
      throw new Error(`local install cannot use symbolic link: ${component}`);
    }
    const wantFile = file && index === parts.length - 1;
    if (wantFile ? !stat.isFile() : !stat.isDirectory()) {
      throw new Error(`local install requires a ${wantFile ? 'regular file' : 'directory'}: ${component}`);
    }
  }
}

/** Check every path an install or uninstall may traverse before changing anything. */
function prepareRuntime(key, { base, local = false, uninstall = false } = {}) {
  let runtime = resolveRuntime(key, { base: local ? (base ?? process.cwd()) : base });
  if (!runtime) throw new Error(`unknown runtime: ${key}`);
  if (local) {
    runtime = resolveRuntime(key, { base: fs.realpathSync(runtime.base) });
    const directories = [runtime.homeDir, runtime.skillsDir, runtime.agentsDir, ...runtime.legacySkillDirs];
    for (const dir of directories) validateLocalPath(runtime.base, dir);
    if (runtime.hooks) validateLocalPath(runtime.base, hooksFile(runtime), true);
    if (runtime.hooks === 'claude') {
      for (const [file] of LEGACY_HOOKS) validateLocalPath(runtime.base, path.join(runtime.homeDir, 'hooks', file), true);
    }
  }
  if (runtime.hooks) {
    readHooksFile(hooksFile(runtime));
    if (!uninstall) hookInvocation(runtime, 'stop', { local });
  }
  return runtime;
}

/** Install for one host. Returns a summary for printing. */
function install(key, { srcDir, base, local = false } = {}) {
  const runtime = prepareRuntime(key, { base, local });
  // Read the sources first too, so a source without skills or agents fails
  // before any installed entry is removed.
  if (!listSkills(srcDir).length || !listAgents(srcDir).length) throw new Error(`${srcDir} holds no skills or agents to install`);
  const cli = installedCli(runtime, { local });
  const legacy = removeLegacy(runtime);
  const skills = copySkills(srcDir, runtime, cli);
  const agents = copyAgents(srcDir, runtime, cli);
  let hooks = null;
  if (runtime.hooks) {
    copyRuntime(srcDir, runtime);
    hooks = registerHooks(runtime, { local });
  }
  return { runtime, skills, agents, hooks, legacy };
}

function uninstall(key, { base, local = false } = {}) {
  const runtime = prepareRuntime(key, { base, local, uninstall: true });
  const removed = removeLegacy(runtime);
  if (pruneOwned(runtime.skillsDir)) removed.push(`${runtime.skillsDir}/god*`);
  if (pruneOwned(runtime.agentsDir)) removed.push(`${runtime.agentsDir}/god*`);
  if (fs.existsSync(runtime.runtimeDir)) {
    fs.rmSync(runtime.runtimeDir, { recursive: true, force: true });
    removed.push(runtime.runtimeDir);
  }
  if (runtime.hooks) sweepStaging(path.dirname(runtime.runtimeDir));
  const hooks = unregisterHooks(runtime, { local });
  if (hooks) removed.push(`hooks in ${hooks}`);
  return { runtime, removed };
}

module.exports = {
  HOOK_EVENTS,
  OWN_HOOK_RE,
  isOwnName,
  listSkills,
  listAgents,
  pruneOwned,
  removeLegacy,
  codexAgentToml,
  installedCli,
  withCli,
  hookGroups,
  isOwnHook,
  isDanglingLegacyHook,
  withoutOwnHooks,
  hooksFile,
  readHooksFile,
  prepareRuntime,
  registerHooks,
  unregisterHooks,
  install,
  uninstall
};
