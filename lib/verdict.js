/**
 * The verdict: a short block for a PR description, commit body, or release
 * notes. It is built only from the ledger and git for the current code, by
 * code. The recorded role identities are declarations from the evidence ledger.
 * Ledger text is printable-only; the ledger can be committed by anyone.
 */

const evidence = require('./evidence');
const inspection = require('./inspection');
const gitTools = require('./git');
const stateStore = require('./state');
const riskTools = require('./risk');
const reviewTools = require('./reviews');
const { declaredCheck } = require('./gate');

const { ledgerText: text } = require('./policy');
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const SHORT = 7;

/**
 * Printable text in a Markdown code span. The fence is one backtick longer
 * than the longest run inside, and text that starts or ends with a backtick
 * gets a space on each side, so the span shows the text exactly.
 */
function codeSpan(value) {
  const body = text(value);
  const longest = Math.max(0, ...(body.match(/`+/g) || []).map(run => run.length));
  const fence = '`'.repeat(longest + 1);
  return /^`|`$/.test(body) ? `${fence} ${body} ${fence}` : `${fence}${body}${fence}`;
}

/**
 * The review judgment for this code: the status, how many rounds it took
 * (review records from the one after the previous pass through this one), who
 * reviewed, and how many findings were dismissed along the way.
 */
function reviewFacts(records, status, required) {
  const record = status.last.review;
  const facts = { status: status.review, required, rounds: null, reviewer: null, builders: [], dismissed: 0 };
  if (!record) return facts;
  const { rounds } = evidence.reviewHistory(records.slice(0, records.indexOf(record)));
  rounds.push(record);
  facts.rounds = rounds.length;
  facts.reviewer = reviewTools.reviewerOf(record) || null;
  facts.builders = evidence.buildersOf(record);
  facts.dismissed = rounds.reduce((sum, entry) => sum + reviewTools.dismissedOf(entry).length, 0);
  return facts;
}

function openRiskCounts(state) {
  const counts = { total: 0 };
  for (const severity of stateStore.SEVERITIES) counts[severity] = state ? stateStore.openRisks(state, severity).length : 0;
  for (const severity of stateStore.SEVERITIES) counts.total += counts[severity];
  return counts;
}

/**
 * The facts behind the verdict for the code as it is now. `base` is a git ref
 * for the risk tier (default: the latest release tag). A ref that names no
 * commit throws.
 */
function compute(root, { base: ref } = {}) {
  const state = stateStore.read(root);
  const base = gitTools.baseFor(root, ref);
  const risk = riskTools.classify(root, { base });
  const { records, problems } = evidence.readAll(root, { inspect: true });
  const errors = problems.filter(problem => problem.severity === 'error').length;
  // The same calls as the ship gate, so the verdict cannot pass what the gate does not.
  const tree = gitTools.treeFingerprint(root);
  const status = evidence.statusFor(records, tree, { command: declaredCheck(state) });
  const details = inspection.inspect({ state, base, tree, records, problems, status }, risk.tier, declaredCheck(state));
  const head = gitTools.headCommit(root);
  const headTree = gitTools.headTree(root);
  const last = status.lastCheck;
  const verdict = {
    head,
    ...details,
    dirty: Boolean(tree && headTree && tree !== headTree),
    risk: { tier: risk.tier, base, reason: risk.reason },
    ledger: { errors, warnings: problems.length - errors },
    check: {
      status: status.check,
      command: last && last.kind === 'verify' ? text(last.command) : null,
      time: last ? text(last.time) : null,
      reason: last && last.kind === 'waive' ? text(last.reason) : null
    },
    review: reviewFacts(records, status, details.workflow.review.required),
    security: { status: status.harden, required: details.workflow.harden.required, reviewer: reviewTools.reviewerOf(status.last.harden) || null },
    openRisks: openRiskCounts(state)
  };
  // Raw evidence stays visible in evidenceDetails. Only a matching round clears a request.
  for (const [key, facts] of [['review', verdict.review], ['harden', verdict.security]]) {
    const stage = details.workflow[key];
    if (facts.status === 'fail') continue;
    if (details.workflow.reason) facts.status = 'blocked';
    else if (stage.mode) facts.status = stage.status;
  }
  // A ledger with edited or invalid records proves nothing, so no pass is claimed.
  if (errors) {
    verdict.check = { status: 'unknown', command: null, time: null, reason: null };
    verdict.review = { status: 'unknown', required: verdict.review.required, rounds: null, reviewer: null, builders: [], dismissed: 0 };
    verdict.security = { status: 'unknown', required: verdict.security.required, reviewer: null };
  }
  return verdict;
}

const UNKNOWN = 'unknown (the ledger has integrity errors)';

function checkLine(check) {
  if (check.status === 'unknown') return UNKNOWN;
  if (check.status === 'pass') return `passed, ${codeSpan(check.command)}, ${text(check.time).slice(0, 10)}`;
  if (check.status === 'fail') return 'failed';
  if (check.status === 'waived') return `waived: ${text(check.reason)}`;
  return 'not run on this code';
}

function reviewLine(review, tier) {
  if (['pending', 'blocked'].includes(review.status)) return review.status;
  if (review.status === 'unknown') return UNKNOWN;
  if (review.status === 'pass') {
    const who = `reviewer ${review.reviewer}`;
    const builders = `; builders ${review.builders.join(', ')}`;
    const dismissed = review.dismissed ? `; ${plural(review.dismissed, 'finding')} dismissed` : '';
    return `passed after ${plural(review.rounds, 'round')}, ${who}${builders}${dismissed}`;
  }
  if (review.status === 'fail') return `failed in round ${review.rounds}`;
  return review.required ? 'not recorded on this code' : `not required (risk ${tier})`;
}

function securityLine(security, tier) {
  if (['pending', 'blocked'].includes(security.status)) return security.status;
  if (security.status === 'unknown') return UNKNOWN;
  if (security.status === 'pass') return `passed, reviewer ${security.reviewer}`;
  if (security.status === 'fail') return 'failed';
  return security.required ? 'not recorded on this code' : `not required (risk ${tier})`;
}

function risksLine(counts) {
  const parts = stateStore.SEVERITIES.filter(severity => counts[severity]).map(severity => `${counts[severity]} ${severity}`);
  return parts.length ? parts.join(', ') : 'none';
}

/** The block, as lines of text. */
function format(verdict) {
  const { tier } = verdict.risk;
  const short = verdict.head ? verdict.head.slice(0, SHORT) : 'no commit';
  const errors = verdict.ledger ? verdict.ledger.errors : 0;
  return [
    `Godpowers verdict for ${short}${verdict.dirty ? ' plus uncommitted changes' : ''} (risk: ${tier})`,
    ...(errors ? [`Ledger: ${plural(errors, 'integrity error')}; no pass is claimed`] : []),
    `Check: ${checkLine(verdict.check)}`,
    `Review: ${reviewLine(verdict.review, tier)}`,
    `Security: ${securityLine(verdict.security, tier)}`,
    `Open risks: ${risksLine(verdict.openRisks)}`,
    ...inspection.lines(verdict)
  ].join('\n');
}

module.exports = { compute, format };
