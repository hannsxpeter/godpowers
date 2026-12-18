/**
 * Supported hosts and where each keeps skills, agents, and hooks.
 *
 * Paths are relative to a base directory: the home directory for a global
 * install, or the current directory for a local one. Claude Code and Codex get
 * skill directories (<name>/SKILL.md) and hooks. OpenCode reads skill
 * directories and Markdown agents, with no hooks.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function flatHost(name, dir, skillsSub = 'skills') {
  return { name, home: dir, skills: `${dir}/${skillsSub}`, skillLayout: 'flat', agents: `${dir}/agents`, agentFormat: 'md', hooks: null };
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
  windsurf: flatHost('Windsurf', '.windsurf', 'rules'),
  opencode: {
    ...flatHost('OpenCode', '.opencode'),
    skillLayout: 'dir',
    agentFormat: 'opencode'
  },
  gemini: flatHost('Gemini CLI', '.gemini'),
  copilot: flatHost('GitHub Copilot', '.copilot'),
  augment: flatHost('Augment', '.augment'),
  trae: flatHost('Trae', '.trae'),
  cline: flatHost('Cline', '.cline'),
  kilo: flatHost('Kilo', '.kilo'),
  antigravity: flatHost('Antigravity', '.antigravity'),
  qwen: flatHost('Qwen Code', '.qwen'),
  codebuddy: flatHost('CodeBuddy', '.codebuddy'),
  pi: flatHost('Pi', '.pi')
};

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
  const runtime = RUNTIMES[key];
  if (!Object.hasOwn(RUNTIMES, key)) return null;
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
  return {
    key,
    ...runtime,
    base,
    homeDir: abs(runtime.home),
    skillsDir: abs(runtime.skills),
    legacySkillDirs: [abs(`${runtime.home}/skills`), ...(runtime.legacySkills || []).map(abs)]
      .filter((dir, index, all) => dir !== abs(runtime.skills) && all.indexOf(dir) === index),
    agentsDir: abs(runtime.agents),
    runtimeDir: abs(`${runtime.home}/godpowers`)
  };
}

module.exports = { RUNTIMES, resolveRuntime, runtimeKeys: () => Object.keys(RUNTIMES) };
