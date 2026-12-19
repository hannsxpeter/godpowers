/** Optional PLAN.md links and advisory coverage on the live tree. */
const { hasDuplicateKeys } = require('./json-keys');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { projectFiles } = require('./paths');
const { sections } = require('./state');
const { ledgerText } = require('./policy');

const MAX_BYTES = 128 * 1024;
const MAX_REQUIREMENTS = 128;
const MAX_LINKS = 16;
const MAX_PATH_CHARS = 256;
const MAX_DIAGNOSTICS = 128;
const REQUIREMENT = /^\s*-\s+(R[1-9]\d{0,5})[:.]\s+(\S.*)$/;
const SLICE = /^\s*-\s+\[([ xX])\]\s+([1-9]\d{0,5})\.\s+\S/;
const ID = /^R[1-9]\d{0,5}$/;
const TOKEN = /^(R[1-9]\d{0,5})@[0-9a-f]{64}$/;
const DECISION = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const PATH_FIELDS = ['files', 'tests', 'docs'];
const FIELDS = ['slices', ...PATH_FIELDS, 'decisions'];

function readSource(root) {
  const { dir, plan } = projectFiles(root);
  const parent = fs.lstatSync(dir);
  if (!parent.isDirectory()) throw new Error('PLAN.md must be inside a regular .godpowers directory');
  const { O_RDONLY, O_NONBLOCK, O_NOFOLLOW } = fs.constants;
  const fd = fs.openSync(plan, O_RDONLY | O_NONBLOCK | O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    const current = fs.lstatSync(plan);
    if (!current.isFile() || !stat.isFile() || current.dev !== stat.dev || current.ino !== stat.ino ||
        fs.realpathSync(dir) !== path.join(fs.realpathSync(root), '.godpowers')) {
      throw new Error('PLAN.md must be a regular project file');
    }
    if (stat.size > MAX_BYTES) return null;
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!count) break;
      offset += count;
    }
    const after = fs.fstatSync(fd);
    if (offset !== stat.size || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs) {
      throw new Error('PLAN.md changed during inspection');
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset));
  } finally {
    fs.closeSync(fd);
  }
}

function looksLikeLinksData({ text }) {
  const line = text.trimStart();
  if (/^(?:(?:\x60{3,}|~{3,})|\{|"[^"]+"\s*:)/.test(line)) return true;
  const array = /^\[\s*(?:[\[\]{"0-9-]|true\b|false\b|null\b|$)/.test(line);
  const markdownLink = /^(?:\[[^\]]+\](?:\(|\[|:)|\[(?! *(?:true|false|null) *\])[\p{L}\p{N}_ -]+\][ \t]+\S)/u.test(line);
  return array && !markdownLink;
}

function readObject(section, error) {
  if (!section?.lines.some(looksLikeLinksData)) return {};
  const text = section.lines.map(entry => entry.text).join('\n').trim();
  const block = /^\x60\x60\x60json[ \t]*\r?\n([\s\S]*)\n\x60\x60\x60$/.exec(text);
  if (block) {
    try {
      const value = JSON.parse(block[1]);
      if (isObject(value)) {
        if (!hasDuplicateKeys(block[1])) return value;
        error(section.line, 'Links contains duplicate JSON keys');
        return null;
      }
    } catch (_) {
      // Report the section without echoing any user data.
    }
  }
  error(section.line, 'Links must contain one fenced JSON object');
  return null;
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validPath(value) {
  return typeof value === 'string' && value.length <= MAX_PATH_CHARS && value === value.trim() &&
    !UNSAFE.test(value) && !/[\\:*?"<>|]/.test(value) &&
    value.split('/').every(part => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git');
}

function pathProblem(root, relative) {
  const candidate = path.join(root, relative);
  let full = candidate;
  // An absent file is normal before implementation, but its existing parents
  // must resolve within the project too.
  for (;;) {
    try {
      const real = fs.realpathSync(full);
      const suffix = path.relative(root, real);
      if (suffix === '..' || suffix.startsWith('..' + path.sep) || path.isAbsolute(suffix)) return 'outside';
      if (full !== candidate) return 'missing';
      return path.relative(full, real) ? 'symlink' : null;
    } catch (error) {
      if (error.code !== 'ENOENT' || full === root) return 'unreadable';
      try {
        if (fs.lstatSync(full, { throwIfNoEntry: false })) return 'unreadable';
      } catch (_) {
        return 'unreadable';
      }
      full = path.dirname(full);
    }
  }
}

function parseRows(parts, error) {
  const requirements = new Map();
  const slices = new Map();
  let current;
  for (const { text, line } of parts.Requirements?.lines || []) {
    const match = REQUIREMENT.exec(text);
    if (match) {
      const [, id, title] = match;
      if (requirements.has(id)) {
        error(line, `duplicate requirement ${id}`);
        requirements.get(id).invalid = true;
        current = null;
      } else if (requirements.size === MAX_REQUIREMENTS) {
        error(line, `too many requirements (limit ${MAX_REQUIREMENTS})`);
        break;
      } else {
        current = { id, text: title.trim(), line };
        requirements.set(id, current);
      }
    } else if (current && /^ {2,}\S/.test(text)) {
      current.text += ` ${text.trim()}`;
    } else {
      current = null;
    }
  }
  for (const { text, line } of parts.Slices?.lines || []) {
    const match = SLICE.exec(text);
    if (!match) continue;
    const number = Number(match[2]);
    if (slices.has(number)) {
      error(line, `duplicate slice ${number}`);
      slices.set(number, null);
    } else {
      slices.set(number, match[1] !== ' ');
    }
  }
  return { requirements, slices };
}

function parseLinks({ root, all, section, row, slices, decisionIds, pathCache, error, warning }) {
  const result = Object.fromEntries(FIELDS.map(field => [field, []]));
  if (all === null || row.invalid) return { ...result, token: null };
  const { id } = row;
  const linked = Object.hasOwn(all, id) ? all[id] : {};
  const line = section?.line ?? row.line;
  if (!isObject(linked)) {
    error(line, `${id} links must be an object`);
    return { ...result, token: null };
  }
  let invalid = false;
  const bad = reason => { invalid = true; error(line, `${id} ${reason}`); };
  if (Object.keys(linked).some(field => !FIELDS.includes(field))) {
    bad('Links contain an unknown field (allowed fields: slices, files, tests, docs, decisions)');
  }
  for (const field of FIELDS) {
    if (!Object.hasOwn(linked, field)) continue;
    if (!Array.isArray(linked[field]) || linked[field].length > MAX_LINKS) {
      bad(`${field} must be an array of up to ${MAX_LINKS} links`);
      continue;
    }
    const values = new Set();
    for (const value of linked[field]) {
      if (field === 'slices') {
        if (!Number.isSafeInteger(value) || !slices.has(value) || slices.get(value) === null) {
          bad('references an unknown or ambiguous slice');
          continue;
        }
      } else if (field === 'decisions') {
        if (typeof value !== 'string' || !DECISION.test(value)) {
          bad('decision links need literal decision IDs');
          continue;
        }
        if (decisionIds && !decisionIds.has(value)) warning(line, `${id} references an unknown decision`);
      } else {
        if (!validPath(value)) {
          bad(`${field} links need literal project-relative paths`);
          continue;
        }
        if (!pathCache.has(value)) pathCache.set(value, pathProblem(root, value));
        const problem = pathCache.get(value);
        if (field === 'tests' && (problem === 'symlink' || /^\.godpowers(?:\/|$)/i.test(value))) {
          bad('tests must use paths bound to the code snapshot');
          continue;
        }
        if (problem === 'outside' || problem === 'unreadable') {
          bad(`${field} links contain a path outside the project or an unreadable path`);
          continue;
        }
        if (problem === 'missing') warning(line, `${id} ${field} link is missing: ${safeText(value)}`);
      }
      values.add(value);
    }
    result[field] = field === 'slices' ? [...values].sort((a, b) => a - b) : [...values].sort();
  }
  const text = row.text.replace(/\s+/g, ' ');
  const digest = crypto.createHash('sha256').update(JSON.stringify([id, text, result])).digest('hex');
  return { ...result, token: invalid ? null : `${id}@${digest}` };
}

function readPlan(root, { decisionIds } = {}) {
  const diagnostics = [];
  const report = (severity, line, message) => {
    if (diagnostics.length < MAX_DIAGNOSTICS) diagnostics.push({ severity, line, message });
    else if (diagnostics.length === MAX_DIAGNOSTICS) diagnostics.push({ severity, line, message: 'Additional plan diagnostics were omitted' });
    else if (severity === 'error') diagnostics[MAX_DIAGNOSTICS].severity = severity;
  };
  const error = (line, message) => report('error', line, message);
  const warning = (line, message) => report('warning', line, message);
  let source = null;
  let canonicalRoot;
  try {
    canonicalRoot = fs.realpathSync(root);
    source = readSource(canonicalRoot);
    if (source === null) warning(1, 'PLAN.md exceeds the 128 KiB size limit. Skipping all plan lint and coverage.');
  } catch (problem) {
    if (problem.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') warning(1, 'PLAN.md contains invalid UTF-8. Skipping all plan lint and coverage.');
    else if (problem.code !== 'ENOENT') error(1, problem.code ? 'PLAN.md is unreadable or unsafe' : problem.message);
  }
  if (source === null) return { available: false, source, parts: {}, requirements: [], diagnostics, slices: new Map() };
  const parts = sections(source.replace(/\r\n/g, '\n'));
  const { requirements, slices } = parseRows(parts, error);
  const section = parts.Links;
  let all = readObject(section, error);
  if (section && (source.match(/^##[ \t]+Links[ \t]*\r?$/gm) || []).length > 1) {
    error(section.line, 'duplicate Links section');
    all = null;
  }
  if (all) {
    for (const id of Object.keys(all).slice(0, MAX_REQUIREMENTS + 1)) {
      if (!requirements.has(id)) error(section.line, `Links references unknown requirement ${ID.test(id) ? id : '(invalid ID)'}`);
    }
  }
  const pathCache = new Map();
  const rows = [...requirements.values()].map(row => ({
    id: row.id, text: row.text, line: row.line,
    ...parseLinks({ root: canonicalRoot, all, section, row, slices, decisionIds, pathCache, error, warning })
  }));
  return { available: rows.length > 0, source, parts, requirements: rows, diagnostics, slices };
}

function validCovers(covers) {
  if (!Array.isArray(covers) || covers.length === 0 || covers.length > MAX_REQUIREMENTS) return false;
  const seen = new Set();
  for (const token of covers) {
    const match = typeof token === 'string' && TOKEN.exec(token);
    if (!match || match[0] !== token || seen.has(match[1])) return false;
    seen.add(match[1]);
  }
  return true;
}

function currentCovers(root, covers) {
  const current = new Set(readPlan(root).requirements.map(row => row.token));
  return covers.filter(token => current.has(token));
}

function validateCovers(root, covers) {
  if (covers === undefined) return;
  if (!validCovers(covers)) throw new Error('--covers needs distinct requirement tokens of the form R1@<64 lowercase hex digits> (one per requirement)');
  const wanted = currentCovers(root, covers);
  if (wanted.length !== covers.length) throw new Error('--covers has unknown requirements or a token that does not match PLAN.md; refresh status --handoff');
}

// Recognize one simple shell command with literal words. Complex shell syntax,
// expansions, redirects and escaped words cannot establish test-path coverage.
function literalArgs(command) {
  if (typeof command !== 'string' || command.length > 8192 || UNSAFE.test(command)) return new Set();
  const start = process.platform === 'win32' ? /(?:[\w./,:=@+-]+|"[^"%!^&|<>]*")(?= |$)/y
    : /(?:[\w./,:=@%+-]+|'[^']*'|"[^"\`$\\]*")(?= |$)/y;
  const words = [];
  let position = 0;
  while (position < command.length) {
    if (command[position] === ' ') {
      position++;
      continue;
    }
    start.lastIndex = position;
    const match = start.exec(command);
    if (!match) return new Set();
    const word = match[0];
    words.push(/^['"]/.test(word) ? word.slice(1, -1) : word);
    position = start.lastIndex;
  }
  return new Set(words.slice(1).map(word => word.replace(/^\.\//, '')));
}

const cell = (status, record) => ({ status, ...(record ? { recordId: safeText(record.id).slice(0, 128) } : {}) });

function safeText(value) {
  const { redact } = require('./evidence');
  return redact(ledgerText(value)).replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, '');
}

function coverage(plan, { records = [], tree, files, ledgerValid = true, reviewRequired = true, reviewRecord } = {}) {
  const { available, diagnostics } = plan;
  const evidence = require('./evidence');
  const trusted = Boolean(tree) && ledgerValid;
  const newest = new Map();
  const columns = new Map(plan.requirements.map(row => [row.id, {
    exercised: cell(trusted ? 'missing' : 'unknown'),
    verified: cell(trusted ? 'missing' : 'unknown'),
    reviewed: cell(reviewRequired ? trusted ? 'missing' : 'unknown' : 'optional')
  }]));
  if (trusted && available) {
    for (const record of records) {
      if (record.kind === 'verify' && record.tree === tree && record.fp === evidence.FP_VERSION) newest.set(record.cmd, record);
    }
    const review = reviewRecord === undefined ? evidence.statusFor(records, tree).last.review : reviewRecord;
    const rows = new Map(plan.requirements.map(row => [row.id, row]));
    for (const record of records) {
      if (!validCovers(record.covers) || record.fp !== evidence.FP_VERSION) continue;
      const verify = record.kind === 'verify' && typeof record.command === 'string' && record.command.trim() &&
        record.cmd === evidence.commandIdentity(record.command);
      const reviewed = record.kind === 'review' && record.verdict === 'pass' && evidence.hasPassIdentity(record);
      if (!verify && !reviewed) continue;
      const args = verify ? literalArgs(record.command) : null;
      for (const token of record.covers) {
        const id = token.split('@', 1)[0];
        const row = rows.get(id);
        if (!row?.token) continue;
        const result = columns.get(id);
        const older = token !== row.token || record.tree !== tree || record.changedDuringRun;
        const namesTest = args && row.tests.some(file => args.has(file));
        const tested = namesTest && row.tests.some(file => args.has(file) && files && Object.hasOwn(files, file));
        const claim = typeof record.claim === 'string' && record.claim.trim();
        const pass = record.ok === true && record.exit === 0 && record.timedOut === false;
        const stale = field => {
          if (result[field].status === 'missing' && record.tree && (pass || reviewed)) result[field] = cell('stale');
        };
        if (reviewed) {
          if (older) stale('reviewed');
          else if (record === review) result.reviewed = cell('pass', record);
        } else if (older) {
          if (namesTest) stale('verified');
          if (claim) stale('exercised');
        } else if (record === newest.get(record.cmd)) {
          if (tested && (pass || result.verified.status !== 'pass')) result.verified = cell(pass ? 'pass' : 'failed', record);
          if (namesTest && !files && result.verified.status === 'missing') result.verified = cell('unknown');
          if (pass && claim && (tested || result.exercised.status !== 'pass')) {
            result.exercised = { ...cell(tested ? 'pass' : 'manual', record), claim: safeText(claim).slice(0, 300) };
          }
        }
      }
    }
  }
  const requirements = plan.requirements.map(({ id, token, slices, text }) => ({
    id, token, text: safeText(text).slice(0, 300),
    implemented: cell(!token ? 'unknown' : !slices.length ? 'unlinked' : slices.every(number => plan.slices.get(number)) ? 'reported' : 'pending'),
    ...columns.get(id)
  }));
  return { available, diagnostics, requirements };
}

function formatCoverage(result) {
  if (!result.available) return 'Requirement coverage unavailable.';
  const lines = ['Requirement coverage', '  ID  Implemented  Exercised  Verified  Reviewed'];
  for (const row of result.requirements) {
    lines.push(`  ${row.id.padEnd(4)}${row.implemented.status.padEnd(13)}${row.exercised.status.padEnd(11)}${row.verified.status.padEnd(10)}${row.reviewed.status}`);
  }
  return lines.join('\n');
}

module.exports = { readPlan, validCovers, currentCovers, validateCovers, coverage, formatCoverage };
