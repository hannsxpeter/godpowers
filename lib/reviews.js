/**
 * Review rounds: how many failed rounds followed the last passing review, who
 * reviewed, and how big the change was in each round.
 */

const { createHash } = require('crypto');
const memory = require('./project-memory');
const { ledgerText } = require('./policy');
const { buildersOf, redact } = require('./evidence');
const gitTools = require('./git');

const ROUND_LIMIT = 3;
// The change must grow by more than this share and by at least this many lines.
const GROWTH_SHARE = { numerator: 5, denominator: 4 };
const GROWTH_MIN_LINES = 20;

// Ledger fields can be anything; ledgerText makes any of them safe to print.
const text = ledgerText;

function shortHead(record) {
  return typeof record.head === 'string' && record.head ? text(record.head).slice(0, 7) : 'no commit';
}

function dismissedOf(record) {
  const list = Array.isArray(record.dismissed) ? record.dismissed : record.dismissed == null ? [] : [record.dismissed];
  return list.map(text).filter(Boolean);
}

/** The reviewer's name as printable text, or '' when the record has none. */
function reviewerOf(record) {
  const label = text(record && record.reviewer).replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, '');
  return redact(label).trim();
}

const count = value => Number.isSafeInteger(value) && value >= 0;

/** A { base, files, added, removed } with a string base and whole-number counts, else null. */
function diffOf(diff) {
  if (!diff || typeof diff !== 'object' || typeof diff.base !== 'string' || !diff.base) return null;
  const { files, added, removed } = diff;
  return count(files) && count(added) && count(removed) ? { base: diff.base, files, added, removed } : null;
}

function describeDiff(diff) {
  return `${diff.files} file${diff.files === 1 ? '' : 's'}, +${diff.added} -${diff.removed} against ${text(diff.base).slice(0, 7)}`;
}

/** The stop-and-rethink message, or '' while the limit is not reached. */
function roundsWarning(failed) {
  return failed >= ROUND_LIMIT
    ? `${failed} failed review rounds since the last pass: stop and rethink the approach (re-plan, or ask the user) before another round.`
    : '';
}

/**
 * The scope-creep message, or ''. `first` is the first review record since the
 * last pass; `current` is the change now as { base, files, added, removed }.
 * Nothing is said unless both sizes are known, were measured against the same
 * base commit, and the change grew by more than 25% and by at least 20 lines.
 */
function growthWarning(first, current) {
  const was = first ? diffOf(first.diff) : null;
  const now = diffOf(current);
  if (!was || !now || was.base !== now.base) return '';
  const before = was.added + was.removed;
  const after = now.added + now.removed;
  const grew = after * GROWTH_SHARE.denominator > before * GROWTH_SHARE.numerator && after - before >= GROWTH_MIN_LINES;
  return grew ? `The change grew from ${before} to ${after} lines during review: cut what review added beyond the goal, or say why it is needed.` : '';
}

/**
 * The change now, measured against the base `ref` names (default: the latest
 * release tag): { base: sha or null, diff: { files, added, removed } or null }.
 * A ref that names no commit throws; any other git trouble gives nulls.
 */
function currentChange(root, ref) {
  const base = gitTools.baseFor(root, ref);
  return { base: base ? base.sha : null, diff: base ? gitTools.diffStat(root, base.sha) : null };
}

/** The current change as a diff record, or null when it is unknown. */
function currentDiff(current) {
  return current && current.base && current.diff ? { base: current.base, ...current.diff } : null;
}

function formatReviews(history, current = null) {
  const { lastPass, rounds, failedSinceLastPass } = history;
  const by = record => {
    const reviewer = reviewerOf(record);
    return reviewer ? ` by ${reviewer}` : '';
  };
  const addBuilders = record => {
    const builders = buildersOf(record);
    if (builders.length) lines.push(`  builders: ${builders.join(', ')}`);
  };
  const lines = [lastPass
    ? `Last passing review: ${shortHead(lastPass)} at ${text(lastPass.time)}${by(lastPass)}: ${text(lastPass.summary)}`
    : 'No passing review yet.'];
  if (lastPass) addBuilders(lastPass);
  rounds.forEach((record, index) => {
    lines.push(`Round ${index + 1}: ${text(record.verdict)} ${shortHead(record)} at ${text(record.time)}${by(record)}: ${text(record.summary)}`);
    addBuilders(record);
    const diff = diffOf(record.diff);
    if (diff) lines.push(`  diff: ${describeDiff(diff)}`);
    for (const note of dismissedOf(record)) lines.push(`  dismissed: ${note}`);
  });
  if (!rounds.length) lines.push('No review rounds since the last pass.');
  const now = currentDiff(current);
  if (now) lines.push(`Current change: ${describeDiff(now)}`);
  for (const warning of [roundsWarning(failedSinceLastPass), growthWarning(rounds[0], now)]) {
    if (warning) lines.push('', warning);
  }
  return lines.join('\n');
}

const TOPIC = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)+$/i;
const CONTRARY = '[contrary] ';
const MAX_GROUPS = 4096;
const MAX_SHOWN = 40;
const MAX_SOURCES = 20;

function groupId(type, text) {
  return `${type}-${createHash('sha256').update(text).digest('hex').slice(0, 24)}`;
}

function addGroup(entries, key, type, scope) {
  if (!entries.has(key)) {
    if (type === 'topic' && entries.size >= MAX_GROUPS) return null;
    entries.set(key, { id: groupId(type, key), scope, occurrences: 0, findings: new Map() });
  }
  return entries.get(key);
}

function addObservation(group, observation, source, counted) {
  if (!counted.has(group)) {
    counted.add(group);
    group.occurrences++;
  }
  if (group.occurrences > MAX_SOURCES) {
    group.truncated = true;
    return;
  }
  const contrary = observation.startsWith(CONTRARY) && observation.length > CONTRARY.length;
  if (!group.findings.has(observation)) {
    if (group.findings.size >= MAX_SOURCES) {
      group.truncated = true;
      return;
    }
    group.findings.set(observation, { observation: contrary ? observation.slice(CONTRARY.length) : observation, contrary, sources: [] });
  }
  const { sources } = group.findings.get(observation);
  if (sources.at(-1)?.id !== source.id) sources.push(source);
}

/** Group only explicitly related observations, once per validated review ID. */
function observations(records, ignored) {
  const seen = new Set();
  const exact = new Map();
  const topics = new Map();
  let limited = false;
  for (const record of records) {
    if (record.kind !== 'review' || !record.corrections || ignored.has(record) || seen.has(record.id)) continue;
    const source = memory.sourceRef(record);
    if (!source) continue;
    seen.add(record.id);
    const counted = new Set();
    for (const { scope, observation } of record.corrections) {
      const group = addGroup(exact, `${scope}\0${observation}`, 'exact', scope);
      addObservation(group, observation, source, counted);
      if (TOPIC.test(scope)) {
        const topic = addGroup(topics, scope, 'topic', scope);
        if (topic) addObservation(topic, observation, source, counted);
        else limited = true;
      }
    }
  }
  const repeated = map => [...map.keys()].sort().map(key => map.get(key)).filter(group => group.occurrences >= 2);
  return { exact: repeated(exact), topics: repeated(topics), limited };
}

function suggestionStatus(projectMemory, groups, limited) {
  const byId = new Map(groups.map(group => [group.id, group]));
  const active = new Map();
  const suppressed = new Set();
  for (const decision of projectMemory.decisions) {
    if (decision.suggestion && decision.status !== 'superseded') {
      if (!active.has(decision.suggestion)) active.set(decision.suggestion, []);
      active.get(decision.suggestion).push(decision);
    }
  }
  for (const [id, decisions] of active) {
    const group = byId.get(id);
    const expected = new Set(group ? [...group.findings.values()].flatMap(finding => finding.sources.map(source => source.id)) : []);
    for (const decision of decisions) {
      const reason = decisions.length > 1 ? 'conflicting-decisions'
        : !group || limited || decision.scope !== group.scope || group.truncated ||
          group.occurrences !== expected.size || decision.sources.length !== expected.size ||
          !decision.sources.every(source => expected.has(source.id)) ? 'suggestion-sources-changed' : null;
      if (reason) {
        decision.status = 'inspect';
        decision.reasons.push(reason);
      } else if (decision.status === 'current' && decision.disposition === 'rejected' && !projectMemory.diagnostics.length) {
        suppressed.add(id);
      }
    }
  }
  return suppressed;
}

function correctionReport(root, records, ignored) {
  const { exact, topics, limited } = observations(records, ignored);
  const projectMemory = memory.collect({ root, records });
  const suppressed = suggestionStatus(projectMemory, [...exact, ...topics], limited);
  const hiddenTopics = new Set(topics.filter(group => suppressed.has(group.id)).map(group => group.scope));
  const matches = exact.filter(group => !hiddenTopics.has(group.scope) && !suppressed.has(group.id));
  const matchesTopics = topics.filter(group => !suppressed.has(group.id));
  const extended = topics.length || projectMemory.decisions.length || projectMemory.diagnostics.length;
  const corrections = (extended ? matches.slice(0, MAX_SHOWN) : matches).map(({ scope, occurrences, id, findings }) => {
    const [observation] = findings.keys();
    return { scope, observation, occurrences, ...(extended ? { id, sources: findings.get(observation).sources } : {}) };
  });
  return {
    corrections,
    ...(topics.length ? { topics: matchesTopics.slice(0, MAX_SHOWN).map(group => ({ ...group, findings: [...group.findings.values()] })) } : {}),
    ...(projectMemory.decisions.length || projectMemory.diagnostics.length ? { memory: projectMemory } : {}),
    ...(extended && (limited || matches.length > MAX_SHOWN || matchesTopics.length > MAX_SHOWN ||
      [...matches, ...matchesTopics].some(group => group.truncated)) ? { limited: true } : {})
  };
}

function formatCorrectionReport(report) {
  const lines = [formatCorrections(report.corrections)];
  for (const topic of report.topics?.slice(0, 8) ?? []) {
    lines.push('', `Topic ${topic.scope} (${topic.id}) in ${topic.occurrences} distinct review records.`);
    for (const finding of topic.findings.slice(0, 8)) {
      lines.push(`  ${finding.contrary ? 'Contrary' : 'Observation'}: ${JSON.stringify(finding.observation)} (${finding.sources.map(source => source.id).join(', ')})`);
    }
    if (topic.findings.length > 8) lines.push('  More observations in JSON.');
  }
  if (report.topics?.length > 8) lines.push('More topics in JSON.');
  const text = report.memory ? memory.formatMemory(report.memory) : '';
  if (text) lines.push('', text);
  if (report.limited) lines.push('Some correction lists were shortened.');
  return lines.join('\n');
}

function formatCorrections(corrections) {
  if (!corrections.length) return 'No repeated scoped observations in the review ledger.';
  const lines = ['Consider a regression test or append an entry to .godpowers/DECISIONS.md after confirming the observation.'];
  for (const { scope, observation, occurrences } of corrections) {
    lines.push('', `Reported in ${occurrences} distinct review records.`,
      `  Observation: ${JSON.stringify(observation)}`,
      '  Decision: <record the agreed action>',
      `  Scope: ${JSON.stringify(scope)}`);
  }
  return lines.join('\n');
}

module.exports = {
  ROUND_LIMIT, text, dismissedOf, reviewerOf, roundsWarning, growthWarning, currentChange, currentDiff, formatReviews,
  correctionReport, formatCorrectionReport
};
