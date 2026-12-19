// Bounded, versioned data shared by STATE.md and round attestations.
const { hasDuplicateKeys } = require('./json-keys');
const { hasControlChar } = require('./policy');

const STAGES = ['review', 'harden'];
const MODES = ['standard', 'council', 'deep'];
const TREE = /^[0-9a-f]{64}$/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const EVIDENCE_ID = /^ev_[0-9a-z]+_[0-9a-f]{6}$/;
const HANDOFF_BYTES = 16 * 1024;
const ROUND_BYTES = 64 * 1024;

function shape(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key));
}

function matches(pattern, value) {
  return typeof value === 'string' && pattern.exec(value)?.[0] === value;
}

function list(value, max, valid) {
  return Array.isArray(value) && value.length <= max && value.every(valid);
}

function unique(value) {
  return new Set(value).size === value.length;
}

function path(value) {
  return typeof value === 'string' && value.length <= 240 && !hasControlChar(value) &&
    !/[:\\]/.test(value) && value.split('/').every(part => part && !['.', '..', '.git', '.godpowers'].includes(part.toLowerCase()));
}

function coordinates(round, stage) {
  return matches(ID, round.id) && matches(TREE, round.tree) && matches(EVIDENCE_ID, round.checkId) &&
    (round.reviewId === undefined || (stage === 'harden' && matches(EVIDENCE_ID, round.reviewId)));
}

function request(value, stage) {
  return shape(value, ['mode', 'round']) && MODES.includes(value.mode) &&
    (value.round === undefined || (shape(value.round, ['id', 'tree', 'checkId', 'reviewId']) && coordinates(value.round, stage)));
}

function assignment(entry) {
  return shape(entry, ['slice', 'paths', 'owner', 'previousOwners']) &&
    Number.isSafeInteger(entry.slice) && entry.slice > 0 && matches(ID, entry.owner) &&
    (entry.previousOwners === undefined || (list(entry.previousOwners, 16, id => matches(ID, id)) &&
      unique([...entry.previousOwners, entry.owner]))) && list(entry.paths, 64, path) && entry.paths.length > 0;
}

// Call after structural validation so both depth and collection sizes are bounded.
function safeText(value, redact) {
  if (typeof value === 'string') return redact(value) === value;
  if (value === null || typeof value !== 'object') return true;
  return Object.values(value).every(entry => safeText(entry, redact));
}

function parse(section, { builderProblem, redact }) {
  if (!section) return { value: null, diagnostics: [] };
  const text = section.lines.map(line => line.text).join('\n').trim();
  if (!/^[^\S\r\n]*(?:```|~~~|\{)/m.test(text)) return { value: null, diagnostics: [] };
  const error = message => ({ value: null, diagnostics: [`Handoff ${message}`] });
  if (section.duplicate) return error('heading may appear only once');
  if (Buffer.byteLength(text) > HANDOFF_BYTES) return error('exceeds the 16 KiB limit');
  const fenced = /^```json[ \t]*\n([\s\S]+)\n```$/.exec(text);
  if (!fenced) return error('must contain one fenced JSON object');
  let value;
  try {
    value = JSON.parse(fenced[1]);
    if (hasDuplicateKeys(fenced[1])) return error('contains duplicate JSON keys');
  } catch {
    return error('has invalid JSON');
  }
  if (!shape(value, ['version', 'workId', 'base', 'builders', 'assignments', 'findings', 'requests']) ||
      value.version !== 1 || !matches(ID, value.workId) || !matches(COMMIT, value.base)) return error('has an invalid version, work ID, or resolved base');
  if (builderProblem(value.builders)) return error('has missing or invalid builder identities');
  if (!list(value.assignments, 64, assignment) || !unique(value.assignments.map(entry => entry.slice)) ||
      !unique(value.assignments.flatMap(entry => entry.paths))) return error('has invalid or ambiguous assignments');
  if (!list(value.findings, 64, id => matches(ID, id)) || !unique(value.findings)) return error('has invalid or duplicate finding IDs');
  if (!shape(value.requests, STAGES) || !Object.entries(value.requests).every(([stage, entry]) => request(entry, stage))) {
    return error('has an invalid review or audit request');
  }
  const rounds = Object.values(value.requests).flatMap(entry => entry.round ? [entry.round.id] : []);
  if (!unique(rounds)) return error('has duplicate round IDs');
  if (!safeText(value, redact)) return error('contains unredacted data');
  return { value, diagnostics: [] };
}

module.exports = { STAGES, MODES, ID, COMMIT, ROUND_BYTES, shape, matches, list, unique, path, coordinates, safeText, parse };
