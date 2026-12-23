/**
 * Supported hosts and where each keeps skills, agents, and hooks.
 *
 * Paths are relative to a base directory: the home directory for a global
 * install, or the current directory for a local one. Claude Code and Codex get
 * skill directories (<name>/SKILL.md) and hooks. OpenCode, Devin and
 * Antigravity read skill directories and Markdown agents, with no hooks.
 *
 * `local` replaces the paths for a project install. `former` lists the
 * folders that earlier versions installed into; an install clears them.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function flatHost(name, dir, skillsSub = 'skills') {
  return { name, home: dir, skills: `${dir}/${skillsSub}`, skillLayout: 'flat', agents: `${dir}/agents`, agentFormat: 'md', hooks: null };
}

function dirHost(name, dir, agentFormat) {
  return { ...flatHost(name, dir), skillLayout: 'dir', agentFormat };
}

const RUNTIMES = {
  claude: {
    name: 'Claude Code',
    home: '.claude',
    skills: '.claude/skills',
    skillLayout: 'dir',
    agents: '.claude/agents',
    agentFormat: 'md',
    hooks: 'claude'
  },
  codex: {
    name: 'Codex',
    home: '.codex',
    skills: '.agents/skills',
    legacySkills: ['.codex/skills'],
    skillLayout: 'dir',
    agents: '.codex/agents',
    agentFormat: 'toml',
    hooks: 'codex'
  },
  cursor: flatHost('Grok Build', '.cursor', 'rules'),
  devin: {
    ...dirHost('Devin', '.config/devin', 'devin'),
    local: { home: '.devin', skills: '.devin/skills', agents: '.devin/agents' },
    former: ['.windsurf/skills', '.windsurf/rules', '.windsurf/agents']
  },
  opencode: {
    ...flatHost('OpenCode', '.opencode'),
    skillLayout: 'dir',
    agentFormat: 'opencode'
  },
  copilot: flatHost('GitHub Copilot', '.copilot'),
  augment: flatHost('Augment', '.augment'),
  trae: flatHost('Trae', '.trae'),
  cline: flatHost('Cline', '.cline'),
  kilo: flatHost('Kilo', '.kilo'),
  antigravity: {
    ...dirHost('Antigravity', '.gemini/config', 'antigravity'),
    // In a project Codex owns .agents/skills and Devin loads .agents/agents.
    // Antigravity also reads .agent, which neither of them does.
    local: { home: '.agent', skills: '.agent/skills', agents: '.agent/agents' },
    former: ['.gemini/skills', '.gemini/agents', '.antigravity/skills', '.antigravity/agents']
  },
  qwen: flatHost('Qwen Code', '.qwen'),
  codebuddy: flatHost('CodeBuddy', '.codebuddy'),
  pi: flatHost('Pi', '.pi')
};

// Flags for renamed or shared hosts.
const ALIASES = { 'grok-build': 'cursor', grok: 'cursor', windsurf: 'devin', gemini: 'antigravity', agy: 'antigravity' };

/** Devin's global config directory: %APPDATA% on Windows, otherwise the XDG one. */
function devinConfigDir(base, env = process.env, platform = process.platform) {
  const windows = platform === 'win32';
  const configured = windows ? env.APPDATA : env.XDG_CONFIG_HOME;
  const fallback = path.join(base, ...(windows ? ['AppData', 'Roaming'] : ['.config']));
  return path.join(configured && path.isAbsolute(configured) ? configured : fallback, 'devin');
}

function samePath(a, b) {
  const real = dir => (fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir));
  return real(a) === real(b);
}

// Resolve the deepest existing directory, allowing a user's global
// dotfiles links to select the profile even before it has been created.
function resolveOpenCodeDirectory(dir) {
  try {
    const target = fs.realpathSync(dir);
    if (!fs.statSync(target).isDirectory()) throw new Error(`OpenCode requires a directory: ${dir}`);
    return target;
  } catch (error) {
    const parent = path.dirname(dir);
    if (error.code !== 'ENOENT' || parent === dir || fs.lstatSync(dir, { throwIfNoEntry: false })) throw error;
    return path.join(resolveOpenCodeDirectory(parent), path.basename(dir));
  }
}

function globalOpenCodeDirectory(dir) {
  const target = resolveOpenCodeDirectory(dir);
  if (target === path.parse(target).root) throw new Error('OpenCode config or profile directory cannot be the filesystem root');
  return target;
}

/** Absolute locations for a runtime. `base` defaults to the home directory. */
function resolveRuntime(key, { base, local = false } = {}) {
  if (!Object.hasOwn(RUNTIMES, key)) return null;
  const runtime = { ...RUNTIMES[key], ...(local ? RUNTIMES[key].local : null) };
  const env = base === undefined ? process.env : {};
  const xdg = key === 'opencode' && !local && base === undefined ? process.env.XDG_CONFIG_HOME : null;
  base ??= local ? process.cwd() : os.homedir();
  if (!path.isAbsolute(base) || path.resolve(base) === path.parse(base).root) {
    throw new Error('home directory must be an absolute path other than the filesystem root');
  }
  if (key === 'opencode') {
    const legacyHomeDir = path.join(base, runtime.home);
    let homeDir = legacyHomeDir;
    if (!local) {
      const config = globalOpenCodeDirectory(xdg && path.isAbsolute(xdg) ? path.resolve(xdg) : path.join(base, '.config'));
      homeDir = globalOpenCodeDirectory(path.join(config, 'opencode'));
      if (!path.relative(resolveOpenCodeDirectory(base), homeDir)) {
        throw new Error('OpenCode profile directory cannot be the home directory');
      }
    }
    return {
      key, ...runtime, base, homeDir,
      profileBase: local ? base : path.dirname(homeDir),
      skillsDir: path.join(homeDir, 'skills'),
      agentsDir: path.join(homeDir, 'agents'),
      legacyHomeDir
    };
  }
  const abs = rel => path.join(base, rel);
  const formerDirs = (runtime.former || []).map(abs);
  const devinHome = key === 'devin' && !local ? devinConfigDir(base, env) : null;
  if (devinHome && samePath(devinHome, base)) throw new Error('Devin config directory cannot be the home directory');
  // Where the other hosts keep their files now, so a cleanup can avoid them.
  const profiles = local ? [] : [devinConfigDir(base, env), path.join(path.dirname(devinConfigDir(base, env)), 'opencode'), abs('.config/opencode')];
  const activeDirs = [
    ...Object.values(RUNTIMES).map(host => (local && host.local) || host).flatMap(host => [abs(host.skills), abs(host.agents)]),
    ...profiles.flatMap(dir => [path.join(dir, 'skills'), path.join(dir, 'agents')])
  ];
  return {
    key,
    ...runtime,
    base,
    homeDir: devinHome || abs(runtime.home),
    formerDirs,
    activeDirs,
    skillsDir: devinHome ? path.join(devinHome, 'skills') : abs(runtime.skills),
    legacySkillDirs: [abs(`${runtime.home}/skills`), ...(runtime.legacySkills || []).map(abs)]
      .filter((dir, index, all) => dir !== abs(runtime.skills) && all.indexOf(dir) === index),
    agentsDir: devinHome ? path.join(devinHome, 'agents') : abs(runtime.agents),
    runtimeDir: path.join(devinHome || abs(runtime.home), 'godpowers')
  };
}

module.exports = { RUNTIMES, ALIASES, resolveRuntime, devinConfigDir, runtimeKeys: () => Object.keys(RUNTIMES) };
