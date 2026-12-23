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
 * OpenCode matches stock files by content. Other hosts recognize the
 * `god`, `god-*`, and `godpowers` names and Godpowers hook commands.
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

/** A folder that is not a link and that this user can change. */
function isOwnDirectory(dir) {
  try {
    if (!fs.lstatSync(dir).isDirectory()) return false;
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Skill, rule and agent folders of a host that has since moved. Links may
 * join a former folder to one still in use, in either direction, so skip both.
 */
function formerEntryDirs(runtime) {
  const active = new Set(runtime.activeDirs.filter(dir => fs.existsSync(dir)).map(dir => fs.realpathSync(dir)));
  return runtime.formerDirs
    .filter(dir => isOwnDirectory(path.dirname(dir)) && isOwnDirectory(dir) && !active.has(fs.realpathSync(dir)));
}

/** Godpowers 6 data left in a former host folder. */
function formerFiles(runtime) {
  return [...new Set(runtime.formerDirs.map(dir => path.dirname(dir)))].filter(isOwnDirectory)
    .flatMap(home => [...LEGACY_DATA_DIRS, ...LEGACY_FILES].map(name => path.join(home, name)))
    .filter(target => fs.existsSync(target));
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
  for (const target of formerFiles(runtime)) {
    fs.rmSync(target, { recursive: true, force: true });
    removed.push(target);
  }
  for (const dir of [...runtime.legacySkillDirs, ...formerEntryDirs(runtime)]) {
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
    `sandbox_mode = "${doc.data.name === 'god-executor' ? 'workspace-write' : 'read-only'}"`,
    `developer_instructions = ${tomlString(doc.body.trim())}`,
    ''
  ].join('\n');
}

// SHA-256 digests of the flat OpenCode sources shipped from v7.0.0 to v7.5.1.
// Match only original bytes at the path of each shipped skill or role.
const OPEN_CODE_FLAT = {
  'agents/god-executor.md': [
    '8uTNPwDWw9zix+w4duAybu5ZAwcg9oPdjbsz8H9fyrw=',
    'EzzSMm9HfKtGrsb9Xy4i9DyIhsNzPkhKO4E9VFiW7K0=',
    'GN7z5fX1S++kLsLNdrpA/pZ0FD/nzXCpv39rtFDtnBs=',
    'grBee22UiVO9Zze3icBMICga1sUA6zkyjVhm7W/s2KM=',
    'uqUaMxlUqg4lpAYWizQINZmkmZlQANnWJsrEG4CvEPE='
  ],
  'agents/god-planner.md': [
    '6PTTLmDXH4k5HBZn+3ENmiYPOfIclJiw/JQhTXXCYhY=',
    'p/cgodTa5J5alZ4T7pn+uJjj1WW55/mMZtzHV7mpfxQ='
  ],
  'agents/god-reviewer.md': [
    'ZwG0Up0XXHGiSM19s1T32vbZ+60Tx7qZtIuCCiY6pf8=',
    'abt5fX2hitVJ0B7tVp+fyLvmRqxTbG25ovokYTrwr1M=',
    'q6VW+2pE9QFuVsgnXM+3FvrQLjzEl4V+5ujD3+DUC3M='
  ],
  'agents/god-security-auditor.md': [
    'FYkdJYNL8GRr1GJnNzAA0WFgFBkbX5iKnGusI96U+LU=',
    'okj84UxcFed2g3JqDLn2spSzxPrLsY/OtSIShSH1pNQ='
  ],
  'skills/god-build/SKILL.md': [
    '0yVebGKzQ8HEbqp6OKGEk5QIq0uhyr0IPOMWev2qGmQ=',
    'Rx4VxX5RbItUX2iGO21Cf5xgNvkubPl8VYiICIzwxyw=',
    'Wbze8apqAWBgodzj0W/Nu1DLc0v4Ju9hcxbabcwoWSE=',
    'eTUIJrgSgJPFVa4erIYZuJ2IccEQRUUrCeK1UYkH8C4=',
    'gNp34p212dgM/O4l/CLIa9jZVvSc525JyWlIyXvzxeI=',
    'wahAkB5YzxnAbk1Q6IFN0XJf8wt6GMUIg+Cgk3tmJXg='
  ],
  'skills/god-harden/SKILL.md': [
    '7/zjd8yCN4I+UBu+aIvZ50w99rpDs1WxxdsOd4wIDLU=',
    'RIk4YlN6Fl4xFzjh/kT8T2JcmO3MWt6QJX2Nlvc5FmQ=',
    'Z0CkFdXM4dfCHjt6Hs3r9Dt9ujifcLMi55QJEM3qFq4=',
    'pX/Fo2mbvrqlC4cakTBUtyyl42TntT1oEIpYAUxPa+w='
  ],
  'skills/god-init/SKILL.md': [
    '0OXK43YJk3SNH7HHrp97wZwjXsGR4670E/a6EvtuIZY=',
    'LWMUyfSKq6/j1M4WBnvsVPy7SSThnRz5tDsG2OQogo0=',
    'VB2b7NP298vD6a2tbGt5U51sNWm73VYvAljKWieAYEU=',
    'p9NkwiqhZwdkGHmifSJfoCOxQ6BVBLaerFSA9kO/ZdM='
  ],
  'skills/god-plan/SKILL.md': [
    'DLWgHz3Ebt20rlIbaPGByKXojMzwL5muGT9cpmc7rDs=',
    'IWQazx5ZfkybEH4N1Gvb09hKqtuydcCnIS51+gYeh3A=',
    'Ikq55cR1HjrRQo9NpJsfcaSZHYpHLhpAnLj5rLg6FMY=',
    'cjeHlBc2nokeyBGomq3iaS2E9ZnsQVdS2aZRR9v4Vb0='
  ],
  'skills/god-review/SKILL.md': [
    '0vmEB3jwEtMvPcI6RTu4vinQ7OsxRPjEiCEluHQbgcY=',
    'LnXgSzKp0EXxvHmTQPQueyztz4nAQjJE2MQg04/uJB4=',
    'nFatg1ksPvNX9SK2+D+wUUo0F6OqPkAaAboClH213dM=',
    'qszciPsoakb1AnUz4ACItLoAVAKXEn47MuONjxsxfTg=',
    'rlqDgujQPBNhbNsLZsGwu+JYBuYzw8Wg+VHi5xw5r9g='
  ],
  'skills/god-ship/SKILL.md': [
    '3Lb8McHZK/PFhJZI5y69a67LyELmm7fj7LSw1tbAla4=',
    '3TULJLKT4oFoTHP5e4vpHJ29xlwZq2LFPsu/9UFhljo=',
    'T3Ieq0tXRKlD0VGed+cS+kNNtMWS8dDVlXnbsIEgmCQ=',
    'ymERrW7tnAXKZoD3LyB8zObR0bbxoMF/uMiD/t3t0Fs='
  ],
  'skills/god-status/SKILL.md': [
    '+AAqien+02WHbmweqZCDDerlQn3GD6wKwfQUPdW/MKc=',
    '1GBgUrywf8g1mLqhkA8yHR2cX1kj0Tqco2JBO18M9rc=',
    '4BPN14Q2+5N4wugnTpz90WDAOF4XY3ahLvStzNho+gk=',
    'GMmImGymJ1cviSaVNi54q+g9kbLofnsEhs4gNdWKpOM=',
    'drWt8kT4IRKZNTeeA+w/aAujjp6AOfMc6qjCeGtDuow=',
    'uwVfm6W3+H6EX2UprkEvRn90JwURebMx2fxWESFofSk='
  ],
  'skills/god/SKILL.md': [
    '94ehzHNLeXaE5eJ8TrbP1OvpF9YfVGRcr+kfmsfixNk=',
    'BMwr+Qsg3r/qjCaOLYIyT6snNT1wTa3BUB0BUADWC0A=',
    'gnmpl4JIoGq1pnmKd8nM5xmVyi97J0EW7Hw4qcYj3HE=',
    'gwy4bekx1KC6TwIpSvzBOlGTQmaCzdvp2Qg9K+TKVWU=',
    'xCEmG44+uC5k0YX/UO2qAXdU31Hwh3tsxIfVrM//pZU='
  ],
  'skills/godpowers/SKILL.md': [
    '2fBqAdVzWqazSze9eAcp+dEyGE4uMrCK66GB8SwnFow=',
    '2jvKb1RZzj8774GcUViPpXEvP5hNa0fnXGGwMue6LAI=',
    '8+22Hydbwsmjw9UC/dw4X1iHv8KERsX03xaqnKb1dSM=',
    'LkWbbHtgYVs7YdQHMVRt8xpdI+r+IaFtXuwSeJTz0Xo=',
    'd2DmbkV70eB6h6HWCksgA4gQ4oHmLU1a9RiBxVKxGK8=',
    'kje+Wwp+rZ+8f2bWxY8LF66c6gMzeJrDBVbkG7CQsrM=',
    'mRyUhEgL8dkjPRqn4LAGbmFA6w+Hx3rExMi/T9Cw7rs='
  ]
};
const OPEN_CODE_PERMISSIONS = [
  'permissions:', '  - action: edit', '    resource: "*"', '    effect: deny',
  '  - action: shell', '    resource: "*"', '    effect: ask'
];
const OPEN_CODE_MARKER = /^(---\n)# godpowers-sha256: ([a-f0-9]{64})\n/;
const digest = (text, encoding = 'hex') => crypto.createHash('sha256').update(text).digest(encoding);

function openCodeDocument(source, agent) {
  const { data, body } = frontmatter.parse(source);
  const header = ['---', `name: ${data.name}`, `description: ${frontmatter.formatScalar(data.description)}`];
  if (agent) {
    header.push('mode: subagent');
    if (data.name !== 'god-executor') header.push(...OPEN_CODE_PERMISSIONS);
  }
  return [...header, '---', body].join('\n');
}

function openCodeDigest(entry, text) {
  return digest(`${entry.sourcePath}\0${text}`);
}

function ownOpenCodeDocument(entry, text) {
  const marker = text && OPEN_CODE_MARKER.exec(text);
  return marker && openCodeDigest(entry, text.replace(OPEN_CODE_MARKER, '$1')) === marker[2];
}

function openCodeEntries(runtime, srcDir) {
  const entries = [];
  for (const kind of ['skills', 'agents']) {
    const agent = kind === 'agents';
    const names = agent ? listAgents(srcDir).map(file => file.slice(0, -3)) : listSkills(srcDir);
    for (const name of names) {
      const sourcePath = agent ? `agents/${name}.md` : `skills/${name}/SKILL.md`;
      const file = path.join(runtime.homeDir, sourcePath);
      const raw = fs.readFileSync(path.join(srcDir, sourcePath), 'utf8');
      const text = openCodeDocument(raw, agent);
      const flat = `${kind}/${name}.md`;
      const flats = [{ base: runtime.profileBase, file: path.join(runtime.homeDir, flat) }];
      if (runtime.legacyHomeDir !== runtime.homeDir) {
        flats.push({ base: runtime.base, file: path.join(runtime.legacyHomeDir, flat) });
      }
      entries.push({ kind, name, sourcePath, file, raw, text, flats });
    }
  }
  return entries;
}

function openCodeLegacy(entry, text) {
  return text !== null && (text === entry.raw || Boolean(OPEN_CODE_FLAT[entry.sourcePath]?.includes(digest(text, 'base64'))));
}

function markedOpenCodeDocument(entry) {
  return entry.text.replace(/^---\n/, `---\n# godpowers-sha256: ${openCodeDigest(entry, entry.text)}\n`);
}

function readOpenCodeFile(base, file) {
  if (installPathProblem(base, file, true)) return null;
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return stat && stat.size <= 65536 ? fs.readFileSync(file, 'utf8') : null;
}

function checkOpenCodeFile(runtime, entry, local) {
  validateInstallPath(runtime.profileBase, entry.file, true, local);
  const current = readOpenCodeFile(runtime.profileBase, entry.file);
  if (fs.existsSync(entry.file) && current !== entry.text
      && !ownOpenCodeDocument(entry, current) && !openCodeLegacy(entry, current)) {
    throw new Error(`OpenCode install would overwrite a custom file: ${entry.file}`);
  }
  return current;
}

function installOpenCode(runtime, entries, local) {
  for (const entry of entries) {
    const { file, text } = entry;
    const current = checkOpenCodeFile(runtime, entry, local);
    if (current === text) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
    const marked = markedOpenCodeDocument(entry);
    if (current === marked) continue;
    writeAtomic(file, marked, 0o644 & ~process.umask(), { exclusive: current === null });
  }
  const legacy = removeOpenCodeLegacy(entries);
  const names = kind => entries.filter(entry => entry.kind === kind).map(entry => entry.name);
  return { runtime, skills: names('skills'), agents: names('agents'), hooks: null, legacy };
}

function removeOpenCodeLegacy(entries) {
  const removed = [];
  for (const entry of entries) {
    for (const { file, base } of entry.flats) {
      if (openCodeLegacy(entry, readOpenCodeFile(base, file))) {
        fs.unlinkSync(file);
        removed.push(file);
      }
    }
  }
  return removed;
}

function uninstallOpenCode(runtime, entries) {
  const removed = removeOpenCodeLegacy(entries);
  for (const entry of entries) {
    const { file, kind } = entry;
    if (!ownOpenCodeDocument(entry, readOpenCodeFile(runtime.profileBase, file))) continue;
    fs.unlinkSync(file);
    removed.push(file);
    if (kind === 'skills') {
      try {
        fs.rmdirSync(path.dirname(file));
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY') throw error;
      }
    }
  }
  return { runtime, removed };
}

function inspectOpenCode(runtime, srcDir) {
  const entries = openCodeEntries(runtime, srcDir);
  const skills = { expected: 0, missing: [] };
  const agents = { expected: 0, missing: [] };
  const legacy = new Map();
  const unrecognizedLegacy = new Map();
  const outdated = [];
  for (const entry of entries) {
    const current = readOpenCodeFile(runtime.profileBase, entry.file);
    const group = entry.kind === 'skills' ? skills : agents;
    group.expected++;
    if (current !== entry.text && current !== markedOpenCodeDocument(entry)) {
      group.missing.push(entry.name);
      if (ownOpenCodeDocument(entry, current)) outdated.push(entry.name);
    }
    for (const { file, base } of entry.flats) {
      const old = file === entry.file ? current : readOpenCodeFile(base, file);
      if (old === null) continue;
      const stock = openCodeLegacy(entry, old);
      // A flat agent has the same path as a native agent. Report unknown
      // content at this path only if it carries the old Claude tools field.
      if (file === entry.file && !stock && typeof frontmatter.parse(old).data.tools !== 'string') continue;
      const counts = stock ? legacy : unrecognizedLegacy;
      const dir = path.dirname(file);
      counts.set(dir, (counts.get(dir) || 0) + 1);
    }
  }
  const summaries = counts => Array.from(counts, ([dir, count]) => `${count} old file(s) in ${dir}`);
  return { skills, agents, legacy: summaries(legacy), unrecognizedLegacy: summaries(unrecognizedLegacy), outdated };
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

// Documented tool names and limits for the read-only roles. The executor
// keeps the host's default tools.
const READ_ONLY_FIELDS = {
  devin: ['allowed-tools: [read, grep, glob]'],
  antigravity: ['tools: [read_file]', 'commandExecutionPolicy: "off"']
};

function hostAgent(source, format) {
  const { data, body } = frontmatter.parse(source);
  return [
    '---',
    `name: ${data.name}`,
    `description: ${frontmatter.formatScalar(data.description)}`,
    ...(data.name === 'god-executor' ? [] : READ_ONLY_FIELDS[format]),
    '---',
    body
  ].join('\n');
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
      const document = Object.hasOwn(READ_ONLY_FIELDS, runtime.agentFormat) ? hostAgent(text, runtime.agentFormat) : text;
      fs.writeFileSync(path.join(runtime.agentsDir, file), document, { flag: 'wx', mode: 0o644 });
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
  const handler = (event, timeout) => ({ type: 'command', ...hookInvocation(runtime, event, opts), timeout });
  return {
    SessionStart: [{ hooks: [handler('session-start', 20)] }],
    UserPromptSubmit: [{ hooks: [handler('user-prompt-submit', 3)] }],
    Stop: [{ hooks: [handler('stop', 120)] }],
    PreToolUse: [{
      matcher: runtime.hooks === 'codex' ? '^Bash$' : 'Bash',
      hooks: [handler('pre-tool-use', 60)]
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
  writeAtomic(target, `${JSON.stringify(data, null, 2)}\n`, mode);
}

function writeAtomic(target, text, mode, { exclusive = false } = {}) {
  const tmp = `${target}.godpowers-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const fd = fs.openSync(tmp, 'wx', mode);
  try {
    try {
      fs.writeSync(fd, text);
      fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
    if (exclusive) placeExclusive(tmp, target);
    else fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function placeExclusive(source, target) {
  try {
    fs.linkSync(source, target);
  } catch (error) {
    if (error.code === 'EEXIST') throw error;
    // Some filesystems do not support hard links. Still forbid replacing a
    // different file that appeared after preflight.
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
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

// Local installs and the OpenCode installer never traverse links inside a profile.
function installPathProblem(base, target, file = false) {
  const parts = path.relative(base, target).split(path.sep);
  let component = base;
  for (const [index, part] of parts.entries()) {
    component = path.join(component, part);
    const stat = fs.lstatSync(component, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink()) return `cannot use symbolic link: ${component}`;
    const wantFile = file && index === parts.length - 1;
    if (wantFile ? !stat.isFile() : !stat.isDirectory()) {
      return `requires a ${wantFile ? 'regular file' : 'directory'}: ${component}`;
    }
  }
  return null;
}

function validateInstallPath(base, target, file, local) {
  const issue = installPathProblem(base, target, file);
  if (issue) throw new Error(`${local ? 'local' : 'OpenCode'} install ${issue}`);
}

/** Check every path an install or uninstall may traverse before changing anything. */
function prepareRuntime(key, { base, srcDir, local = false, uninstall = false } = {}) {
  let runtime = resolveRuntime(key, { base, local });
  if (!runtime) throw new Error(`unknown runtime: ${key}`);
  if (local) runtime = resolveRuntime(key, { base: fs.realpathSync(runtime.base), local });
  if (runtime.key === 'opencode') {
    for (const dir of [runtime.skillsDir, runtime.agentsDir]) {
      validateInstallPath(runtime.profileBase, dir, false, local);
    }
    if (!uninstall && srcDir) {
      for (const entry of openCodeEntries(runtime, srcDir)) checkOpenCodeFile(runtime, entry, local);
    }
    return runtime;
  }
  if (local) {
    const directories = [runtime.homeDir, runtime.skillsDir, runtime.agentsDir, ...runtime.legacySkillDirs];
    for (const dir of directories) validateInstallPath(runtime.base, dir, false, true);
    if (runtime.hooks) validateInstallPath(runtime.base, hooksFile(runtime), true, true);
    if (runtime.hooks === 'claude') {
      for (const [file] of LEGACY_HOOKS) validateInstallPath(runtime.base, path.join(runtime.homeDir, 'hooks', file), true, true);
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
  const runtime = prepareRuntime(key, { base, srcDir, local });
  // Read the sources first too, so a source without skills or agents fails
  // before any installed entry is removed.
  if (!listSkills(srcDir).length || !listAgents(srcDir).length) throw new Error(`${srcDir} holds no skills or agents to install`);
  if (key === 'opencode') return installOpenCode(runtime, openCodeEntries(runtime, srcDir), local);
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

function uninstall(key, { base, srcDir = path.join(__dirname, '..'), local = false } = {}) {
  const runtime = prepareRuntime(key, { base, local, uninstall: true });
  if (key === 'opencode') return uninstallOpenCode(runtime, openCodeEntries(runtime, srcDir));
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
  formerEntryDirs,
  formerFiles,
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
  inspectOpenCode,
  registerHooks,
  unregisterHooks,
  install,
  uninstall
};
