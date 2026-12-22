const handoff = require('./handoff');
const { hasControlChar } = require('./policy');

const VERDICTS = ['pass', 'fail'];
const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const DISPOSITIONS = ['accepted', 'dismissed', 'resolved', 'unverified'];
const isOpen = finding => finding.status === 'accepted' || finding.status === 'unverified';
const id = value => handoff.matches(handoff.ID, value);
const { shape, list, unique } = handoff;
const roundIdKey = (workId, id) => `${workId}/${id}`;

function text(value, max = 400) {
  return typeof value === 'string' && value.length <= max && value.trim() !== '' &&
    !hasControlChar(value) && !/[\u202a-\u202e\u2066-\u2069]/.test(value);
}

function finding(entry) {
  return shape(entry, ['id', 'severity', 'location', 'evidence', 'consequence', 'requirements', 'tests']) &&
    id(entry.id) && SEVERITIES.includes(entry.severity) && text(entry.location, 240) &&
    text(entry.evidence) && text(entry.consequence) && list(entry.requirements, 16, id) &&
    unique(entry.requirements) && list(entry.tests, 16, handoff.path) && unique(entry.tests);
}

function assessment(entry, count) {
  return shape(entry, ['perspective', 'session', 'identity', 'scope', 'gaps', 'verdict', 'findings']) &&
    Number.isInteger(entry.perspective) && entry.perspective >= 1 && entry.perspective <= count &&
    id(entry.session) && text(entry.identity, 100) && VERDICTS.includes(entry.verdict) &&
    list(entry.scope, 16, value => text(value)) && entry.scope.length > 0 &&
    list(entry.gaps, 16, value => text(value)) && list(entry.findings, 32, finding) &&
    unique(entry.findings.map(item => item.id));
}

function disposition(entry) {
  return shape(entry, ['id', 'status', 'evidence']) && id(entry.id) &&
    DISPOSITIONS.includes(entry.status) && text(entry.evidence);
}

function followupValid(round, raised) {
  if (round.mode !== 'deep') return round.followup === undefined;
  const disputed = new Set([...raised].filter(([, reports]) =>
    reports.length < 3 || !reports.every(report => report.severity === reports[0].severity && report.verdict === reports[0].verdict)).map(([id]) => id));
  const followup = round.followup ?? [];
  const expected = disputed.size * 3;
  return round.followup !== null &&
    list(followup, expected, entry => shape(entry, ['perspective', 'id', 'verdict', 'evidence']) &&
      [1, 2, 3].includes(entry.perspective) && disputed.has(entry.id) &&
      VERDICTS.includes(entry.verdict) && text(entry.evidence)) &&
    followup.length === expected && unique(followup.map(entry => `${entry.perspective}/${entry.id}`));
}

/** Validate the report before recording and whenever reading a tracked attestation. */
function reportProblem(round, { builders, identityProblem, redact }) {
  if (!shape(round, ['version', 'workId', 'base', 'stage', 'mode', 'id', 'tree', 'checkId', 'reviewId',
    'designated', 'assessments', 'verdict', 'dispositions', 'followup']) ||
    round.version !== 1 || !id(round.workId) || !handoff.matches(handoff.COMMIT, round.base) ||
    !handoff.STAGES.includes(round.stage) || !handoff.MODES.includes(round.mode) ||
    !handoff.coordinates(round, round.stage) || !VERDICTS.includes(round.verdict)) return 'invalid round coordinates';
  const count = round.mode === 'standard' ? 1 : 3;
  if (!list(round.assessments, count, entry => assessment(entry, count)) || round.assessments.length !== count ||
      !unique(round.assessments.map(entry => entry.perspective)) || !unique(round.assessments.map(entry => entry.session)) ||
      !round.assessments.some(entry => entry.perspective === round.designated)) return 'missing or duplicate Council assessments or sessions';
  const declared = round.assessments.find(entry => identityProblem(entry.identity, builders));
  if (declared) return 'a Council participant lacks an eligible identity, or the builder list is invalid';
  if (!list(round.dispositions, 64, disposition) || !unique(round.dispositions.map(entry => entry.id))) {
    return 'invalid or duplicate finding dispositions';
  }
  const raised = new Map();
  for (const entry of round.assessments) {
    for (const item of entry.findings) {
      if (!raised.has(item.id)) raised.set(item.id, []);
      raised.get(item.id).push({ severity: item.severity, verdict: entry.verdict });
    }
  }
  const dispositions = new Map(round.dispositions.map(entry => [entry.id, entry]));
  for (const [id, reports] of raised) {
    const entry = dispositions.get(id);
    if (!entry) return 'a reported finding lacks a disposition';
    if (entry.status === 'resolved' && reports.some(item => ['critical', 'high'].includes(item.severity))) {
      return 'a current critical or high finding requires a fix and a new round, or a reasoned dismissal';
    }
  }
  if (round.verdict === 'pass' && round.dispositions.some(isOpen)) return 'unresolved findings block a pass';
  if (round.verdict === 'pass' && round.assessments.some(entry =>
    entry.verdict === 'fail' && entry.findings.length === 0)) return 'an unexplained failing assessment blocks a pass';
  if (!followupValid(round, raised)) return 'invalid deep follow-up or no disputed finding';
  const serialized = JSON.stringify(round);
  if (Buffer.byteLength(serialized) > handoff.ROUND_BYTES) return 'round exceeds the 64 KiB limit';
  if (!handoff.safeText(round, redact)) return 'round contains unredacted data';
  return null;
}

function sameList(a, b) {
  return a.length === b.length && a.every(entry => b.includes(entry));
}

function pending(request, prerequisites, reason = 'round-pending', result = {}) {
  return {
    required: true, mode: request.mode, status: 'pending', reason, recordId: null,
    roundId: request.round?.id ?? null, prerequisites, ...result
  };
}

function absent(required) {
  return { required, mode: null, status: 'not-requested', reason: null, recordId: null, roundId: null, prerequisites: null };
}

function sameRound(round, value, stage, request) {
  return round.workId === value.workId && round.base === value.base && round.stage === stage && round.mode === request.mode &&
    ['id', 'tree', 'checkId', 'reviewId'].every(key => round[key] === request.round[key]);
}

function currentCheck(status) {
  const record = status.lastCheck;
  return status.check === 'pass' && record?.ok === true && record.exit === 0 &&
    !record.changedDuringRun && !record.timedOut ? record : null;
}

function checkStage(context, stage, request, prerequisites, minimumIndex) {
  const { tree, value, status, byRound, index } = context;
  const brief = request.round;
  if (!brief) return pending(request, prerequisites);
  if (brief.tree !== tree) return pending(request, prerequisites, 'round-stale');
  if (!prerequisites.checkId || brief.checkId !== prerequisites.checkId ||
      brief.reviewId !== (prerequisites.reviewId ?? undefined)) return pending(request, prerequisites, 'round-prerequisites');
  const record = byRound.get(roundIdKey(value.workId, brief.id));
  if (!record) return pending(request, prerequisites);
  if (!sameRound(record.round, value, stage, request) || !sameList(record.roundBuilders, value.builders) ||
      index.get(record) <= minimumIndex || status.last[stage] !== record) {
    return pending(request, prerequisites, 'round-conflict', { status: 'blocked', recordId: record.id });
  }
  return pending(request, prerequisites, record.verdict === 'fail' ? 'round-failed' : 'round-recorded', {
    status: record.verdict, recordId: record.id
  });
}

/** A single recovery decision, reused by record, status, verdict, and ship. */
function completion({ state, base, tree, records, problems, status, required }) {
  const saved = state?.handoff;
  const value = saved?.value;
  const result = { active: false, reason: null, workId: value?.workId ?? null, review: absent(required.review), harden: absent(required.harden) };
  if (saved?.diagnostics?.length) return { ...result, active: true, reason: 'handoff-invalid' };
  if (!value) return result;
  const index = new Map(records.map((record, position) => [record, position]));
  const byRound = new Map();
  let auditFailure = null;
  for (const record of records) {
    if (!record.round) continue;
    byRound.set(roundIdKey(record.round.workId, record.round.id), record);
    if (record.kind === 'harden' && record.verdict === 'fail' &&
        record.round.workId === value.workId && record.round.base === value.base) auditFailure = record;
  }
  const reviewRequest = value.requests.review;
  const audit = value.requests.harden ?? (auditFailure ? { mode: auditFailure.round.mode } : null);
  const review = reviewRequest ?? (auditFailure ? { mode: 'standard' } : null);
  if (!review && !audit) return result;
  result.active = true;
  const checked = currentCheck(status);
  const checkId = checked?.id ?? null;
  const checkIndex = index.get(checked) ?? -1;
  const fixIndex = index.get(auditFailure) ?? -1;
  const checkedAfterFix = checkIndex > fixIndex;
  const fault = !tree ? 'tree-unavailable' : value.base !== base?.sha ? 'handoff-base' :
    problems.some(entry => entry.severity === 'error') ? 'ledger-invalid' : null;
  if (fault) {
    result.reason = fault;
    if (fault === 'handoff-base') result.savedBase = value.base;
    if (review) result.review = pending(review, { checkId: null, reviewId: null }, fault, { status: 'blocked' });
    if (audit) result.harden = pending(audit, { checkId: null, reviewId: null }, fault, { status: 'blocked' });
    return result;
  }

  const availableCheck = checkedAfterFix ? checkId : null;
  const context = { tree, value, status, byRound, index };
  const reviewPrerequisites = { checkId: availableCheck, reviewId: null };
  const lastReview = status.last.review;
  // Legacy review attestations can be prerequisites when no review mode was requested.
  const eligibleReview = status.review === 'pass' && lastReview?.diff?.base === value.base &&
    index.get(lastReview) > Math.max(fixIndex, checkIndex) && availableCheck &&
    value.builders.every(builder => lastReview.builders.includes(builder));
  if (reviewRequest) result.review = checkStage(context, 'review', reviewRequest, reviewPrerequisites, checkIndex);
  else if (review) result.review = eligibleReview ?
    pending(review, reviewPrerequisites, 'round-recorded', { status: 'pass', recordId: lastReview.id }) :
    pending(review, reviewPrerequisites, 'audit-correction-review');
  if (!audit) return result;

  const needsReview = required.review || Boolean(review);
  const reviewId = needsReview && (review ? result.review.status === 'pass' : eligibleReview) ? lastReview.id : null;
  const prerequisites = { checkId: availableCheck, reviewId };
  result.harden = needsReview && !reviewId ?
    pending(audit, prerequisites, 'audit-needs-review') :
    checkStage(context, 'harden', audit, prerequisites, needsReview ? index.get(lastReview) : checkIndex);
  // Recover the failure itself even though a subsequent check and review are needed.
  if (auditFailure && audit.round?.id === auditFailure.round.id && audit.round.tree === tree &&
      sameRound(auditFailure.round, value, 'harden', audit)) {
    const matchesLast = status.last.harden === auditFailure;
    result.harden = pending(audit, prerequisites, matchesLast ? 'round-failed' : 'round-conflict', {
      status: matchesLast ? 'fail' : 'blocked', recordId: auditFailure.id
    });
  }
  return result;
}

/** Reject late, replayed, or contradictory results under the evidence lock. */
function submissionProblem(round, context, completionResult) {
  const { records, state } = context;
  if (records.some(record => record.round?.workId === round.workId && record.round.id === round.id)) return 'round ID is already recorded';
  if (round.tree !== context.tree) return 'worktree changed since the round fingerprint was captured';
  const value = state?.handoff?.value;
  const request = value?.requests[round.stage];
  if (!request?.round || !sameRound(round, value, round.stage, request)) return 'round does not match the saved Handoff request';
  const stage = completionResult[round.stage];
  if (completionResult.reason || stage.status !== 'pending' || !stage.prerequisites.checkId ||
      round.checkId !== stage.prerequisites.checkId || round.reviewId !== (stage.prerequisites.reviewId ?? undefined) ||
      stage.reason === 'audit-needs-review') return 'round lacks the current check, review, or resolved base prerequisite';
  return null;
}

const roundKey = round => `${round.workId}/${round.base}/${round.stage}`;

function missingDisposition(round, prior) {
  if (!prior) return false;
  const dispositions = new Set(round.dispositions.map(entry => entry.id));
  return prior.dispositions.some(entry => isOpen(entry) && !dispositions.has(entry.id));
}

function comparison(round, prior) {
  const before = new Set(prior?.dispositions.map(entry => entry.id));
  const changes = { new: [], recurring: [], resolved: [], unverified: [], dismissed: [] };
  for (const entry of round.dispositions) {
    const category = entry.status === 'accepted' ? (before.has(entry.id) ? 'recurring' : 'new') : entry.status;
    changes[category].push(entry.id);
  }
  return changes;
}

function formatRound(record, records) {
  const { round } = record;
  let prior;
  for (const entry of records) {
    if (entry.round && roundKey(entry.round) === roundKey(round)) prior = entry.round;
  }
  const changes = comparison(round, prior);
  const summary = Object.entries(changes).filter(([, ids]) => ids.length)
    .map(([status, ids]) => `${status}: ${ids.join(', ')}`);
  const verdicts = round.assessments.map(entry => `perspective ${entry.perspective} ${entry.verdict}`);
  return [`Round ${round.id} (${round.mode}): ${verdicts.join(', ')}.`, ...summary];
}

module.exports = { reportProblem, completion, submissionProblem, sameList, roundIdKey, roundKey, missingDisposition, comparison, formatRound };
