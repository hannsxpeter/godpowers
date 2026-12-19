/** Read advisory decision annotations. Prose is preserved on disk. */
const fs = require('fs');
const path = require('path');
const { hasDuplicateKeys } = require('./json-keys');
const { redact } = require('./evidence');
const gitTools = require('./git');

const FILE = '.godpowers/DECISIONS.md';
const MAX_BYTES = 128 * 1024;
const MAX_DECISIONS = 64;
const MAX_ANCHORS = 20;
const MAX_DIAGNOSTICS = 16;
const ID = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const RECORD_ID = /^ev_[a-z0-9]{1,40}_[0-9a-f]{6}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const HASH = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const CANDIDATE = /^(?:topic|exact)-[a-f0-9]{24}$/;
const DISPOSITIONS = new Set(['accepted', 'rejected', 'deferred', 'reopened', 'superseded']);
const FIELDS = new Set(['id', 'scope', 'disposition', 'reason', 'sources', 'paths', 'revisit', 'supersedes', 'suggestion']);
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\ufffd]/u;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const matches = (pattern, value) => typeof value === 'string' && !UNSAFE.test(value) && pattern.test(value);

function safeText(value, length) {
  return typeof value === 'string' && value.length <= length && value.length > 0 &&
    value === value.trim() && !UNSAFE.test(value) && redact(value) === value;
}

function literalPath(value) {
  return safeText(value, 512) && !/[\\:*?"<>|\[\]]/.test(value) &&
    value.split('/').every(part => part && !/[ .]$/.test(part) && !/^\.git$/i.test(part) &&
      !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part));
}

/** Check the path from the project boundary without following symlinks. */
function inspectPath(root, rel) {
  if (!literalPath(rel)) return { state: 'unsafe' };
  let full = root;
  const parts = rel.split('/');
  try {
    for (const [index, part] of parts.entries()) {
      full = path.join(full, part);
      const stat = fs.lstatSync(full, { throwIfNoEntry: false });
      if (!stat) return { state: 'missing' };
      if (index === parts.length - 1 && stat.isFile()) return { state: 'file', stat };
      if (index === parts.length - 1 || !stat.isDirectory()) return { state: 'unsafe' };
    }
  } catch (_) {
    return { state: 'unavailable' };
  }
}

function hashOf(files, rel) {
  return files && Object.hasOwn(files, rel) && matches(HASH, files[rel]) ? files[rel] : null;
}

function sourceRef(record) {
  if (!['review', 'harden'].includes(record.kind) || !matches(RECORD_ID, record.id) || !matches(DIGEST, record.digest)) return null;
  return { id: record.id, digest: record.digest, kind: record.kind };
}

function dateOnly(value) {
  if (!matches(/^\d{4}-\d{2}-\d{2}$/, value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function normalize(entry, date, line) {
  if (!object(entry) || Object.keys(entry).some(key => !FIELDS.has(key))) return null;
  const { id, scope, disposition, reason, sources = [], paths = {}, revisit, supersedes, suggestion } = entry;
  if (!matches(ID, id) || !safeText(scope, 100) || redact(`${scope}: ${reason}`) !== `${scope}: ${reason}` ||
      !DISPOSITIONS.has(disposition) || !safeText(reason, 400)) return null;
  const sourceIds = new Set();
  if (!Array.isArray(sources) || sources.length > MAX_ANCHORS || !sources.every(source => {
    if (!object(source) || Object.keys(source).length !== 2 || !matches(RECORD_ID, source.id) ||
        !matches(DIGEST, source.digest) || sourceIds.has(source.id)) return false;
    sourceIds.add(source.id);
    return true;
  })) return null;
  if (!object(paths) || Object.keys(paths).length > MAX_ANCHORS ||
      !Object.entries(paths).every(([rel, hash]) => literalPath(rel) && matches(HASH, hash))) return null;
  if (revisit !== undefined && !dateOnly(revisit)) return null;
  if (disposition === 'deferred' && revisit === undefined) return null;
  if (supersedes !== undefined && !matches(ID, supersedes)) return null;
  if (suggestion !== undefined && (!matches(CANDIDATE, suggestion) || !sources.length)) return null;
  return { ...entry, sources, paths, date, line };
}

function parse(text) {
  const diagnostics = [];
  const decisions = new Map();
  const duplicate = new Set();
  const issue = (line, code) => {
    if (diagnostics.length < MAX_DIAGNOSTICS) diagnostics.push({ line, code });
  };
  let date = null;
  let used = false;
  let currentId;
  let fence = null;
  let block = null;
  let entries = 0;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (closing && closing[0] === fence[0] && closing.length >= fence.length) {
        if (block) {
          let decision = null;
          try {
            const json = block.lines.join('\n');
            const entry = JSON.parse(json);
            if (date && !used && !hasDuplicateKeys(json)) decision = normalize(entry, date, block.line);
          } catch (_) {
            // Report only the line. Parser errors may contain private text.
          }
          if (!decision) issue(block.line, 'invalid-decision');
          else if (decisions.has(decision.id) || duplicate.has(decision.id)) {
            decisions.delete(decision.id);
            duplicate.add(decision.id);
            issue(block.line, 'duplicate-decision');
          } else {
            decisions.set(decision.id, decision);
            currentId = decision.id;
          }
          used = true;
          block = null;
        }
        fence = null;
      } else if (block) {
        block.lines.push(line);
      }
      continue;
    }
    if (/^ {0,3}#{1,2}\s/.test(line)) {
      const heading = /^ {0,3}## (\d{4}-\d{2}-\d{2}):\s+\S/.exec(line);
      date = heading && dateOnly(heading[1]) ? heading[1] : null;
      used = false;
      currentId = undefined;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})\s*(.*?)\s*$/.exec(line);
    if (!open) continue;
    fence = open[1];
    if (fence[0] === '`' && open[2] === 'godpowers-decision') {
      if (used && currentId) decisions.delete(currentId);
      if (++entries > MAX_DECISIONS) {
        issue(index + 1, 'decision-limit');
        break;
      }
      block = { line: index + 1, lines: [] };
    }
  }
  if (block) issue(block.line, 'invalid-decision');
  return { decisions: [...decisions.values()], diagnostics };
}

function read(root) {
  const problem = code => ({ decisions: [], diagnostics: [{ line: 1, code }] });
  const initial = inspectPath(root, FILE);
  if (initial.state === 'missing') return { decisions: [], diagnostics: [] };
  if (initial.state !== 'file') return problem('decisions-unreadable');
  try {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(path.join(root, FILE), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      const stat = fs.fstatSync(fd);
      const inspected = inspectPath(root, FILE);
      if (!stat.isFile() || stat.dev !== initial.stat.dev || stat.ino !== initial.stat.ino ||
          inspected.state !== 'file' || inspected.stat.dev !== stat.dev || inspected.stat.ino !== stat.ino) {
        return problem('decisions-unreadable');
      }
      if (stat.size > MAX_BYTES) return problem('decisions-too-large');
      const data = Buffer.alloc(stat.size + 1);
      let bytes = 0;
      while (bytes < data.length) {
        const count = fs.readSync(fd, data, bytes, data.length - bytes, bytes);
        if (!count) break;
        bytes += count;
      }
      const after = fs.fstatSync(fd);
      if (bytes !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) return problem('decisions-unreadable');
      const text = data.toString('utf8', 0, bytes);
      return Object.defineProperty(parse(text), 'text', { value: text });
    } finally {
      fs.closeSync(fd);
    }
  } catch (_) {
    return problem('decisions-unreadable');
  }
}

function collect({ root, records, snapshot, now = new Date(), parsed = read(root) }) {
  const { decisions, diagnostics } = parsed;
  const named = new Map(decisions.map(decision => [decision.id, decision]));
  const successors = new Map();
  const predecessors = new Set();
  const wanted = new Set(decisions.flatMap(decision => decision.sources.map(source => source.id)));
  const sourcesById = new Map();
  for (const record of records) {
    if (!wanted.has(record.id)) continue;
    const source = sourceRef(record);
    if (!source) continue;
    const prior = sourcesById.get(source.id);
    sourcesById.set(source.id, prior === undefined || prior?.digest === source.digest ? source : null);
  }
  for (const decision of decisions) {
    const prior = named.get(decision.supersedes);
    if (!prior || prior.line >= decision.line || prior.scope !== decision.scope) continue;
    if (!successors.has(prior.id)) successors.set(prior.id, []);
    successors.get(prior.id).push(decision.id);
    predecessors.add(decision.id);
  }
  if (snapshot === undefined && decisions.some(decision => Object.keys(decision.paths).length)) snapshot = gitTools.snapshot(root);
  const today = now.toISOString().slice(0, 10);
  return {
    diagnostics,
    decisions: decisions.map(decision => {
      const reasons = new Set();
      const next = successors.get(decision.id) || [];
      if (decision.supersedes && !predecessors.has(decision.id)) reasons.add('invalid-predecessor');
      if (next.length > 1 || (decision.supersedes && successors.get(decision.supersedes)?.length > 1)) reasons.add('conflicting-successors');
      const sources = decision.sources.map(source => {
        const current = sourcesById.get(source.id);
        const status = !current ? 'unavailable' : current.digest !== source.digest ? 'changed' : 'current';
        if (status !== 'current') reasons.add(`source-${status}`);
        return { ...source, kind: current?.kind ?? null, status };
      });
      for (const [rel, expected] of Object.entries(decision.paths)) {
        const state = inspectPath(root, rel).state;
        const actual = state === 'file' ? hashOf(snapshot?.files, rel) : null;
        if (!actual) reasons.add('path-unavailable');
        else if (actual !== expected) reasons.add('path-changed');
      }
      if (decision.revisit && decision.revisit <= today) reasons.add('revisit-due');
      if (decision.disposition === 'reopened') reasons.add('explicitly-reopened');
      const supersededBy = next.length === 1 ? next[0] : null;
      return {
        ...decision, sources, status: supersededBy ? 'superseded' : reasons.size ? 'inspect' : 'current',
        supersededBy, reasons: [...reasons]
      };
    })
  };
}

function formatMemory({ decisions, diagnostics }) {
  const visible = decisions.filter(decision => decision.status !== 'superseded' && (decision.status === 'inspect' || decision.disposition !== 'rejected'));
  const lines = visible.slice(0, 8).map(decision => {
    const details = decision.reasons.length ? ` (${decision.reasons.join(', ').replaceAll('-', ' ')})` : '';
    return `  ${decision.id} [${decision.scope}, ${decision.disposition}]${details} ${decision.reason}`;
  });
  if (visible.length > lines.length) lines.push(`  ${visible.length - lines.length} more decisions in JSON.`);
  for (const { line, code } of diagnostics) lines.push(`  DECISIONS.md:${line}: ${code.replaceAll('-', ' ')}`);
  return lines.length ? ['Project memory', ...lines].join('\n') : '';
}

module.exports = { read, collect, formatMemory, inspectPath, literalPath, hashOf, sourceRef };
