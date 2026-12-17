/**
 * `godpowers status`: one read-only view of state, evidence, and risks.
 */

const fs = require('node:fs');

const { DIR, layout, cliCommand, projectFiles } = require('./paths');
const stateStore = require('./state');
const evidence = require('./evidence');
const gitTools = require('./git');
const lint = require('./lint');
const reviewTools = require('./reviews');
const { plain, showPath } = require('./policy');
const context = require('./context');
const { localGit } = require('./turn');

const HANDOFF_PATH_LIMIT = 12;
const MAX_STATE_BLOB_BYTES = 64 * 1024;
const NEXT_LABEL = 'Recorded Next (context only)';
const NEXT_WARNING = 'The saved STATE.md predates HEAD. Check current code and evidence before following the recorded Next.';

function clip(text, max) {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

function firstLine(text, max = 160) {
  const line = plain(String(text || '').split('\n').map(l => l.replace(/^\s*-\s+/, '').trim()).find(Boolean) || '');
  return clip(line, max);
}

function localOutput(root, args, maxBuffer) {
  const result = localGit(root, args, maxBuffer);
  return result.status === 0 && !result.error ? result.stdout : null;
}

function recordedNextWarning(root, stateBytes, checkout) {
  if (stateBytes.length > MAX_STATE_BLOB_BYTES) return null;
  const head = checkout ? checkout.head
    : localOutput(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])?.toString().trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) return null;
  const statePath = `./${DIR}/STATE.md`;
  const atHead = localOutput(root, ['cat-file', 'blob', `${head}:${statePath}`], MAX_STATE_BLOB_BYTES);
  if (!atHead?.equals(stateBytes)) return null;
  // A first-parent comparison proves one later commit without walking history.
  const atParent = localOutput(root, ['cat-file', 'blob', `${head}^:${statePath}`], MAX_STATE_BLOB_BYTES);
  return atParent?.equals(stateBytes) ? NEXT_WARNING : null;
}

function collect(root, { handoff = false, snapshot, includeLint = true } = {}) {
  const kind = layout(root);
  const info = { root, layout: kind };
  if (kind !== 'v7') return handoff ? { layout: kind } : info;
  const stateBytes = fs.readFileSync(projectFiles(root).state);
  const state = stateStore.parse(stateBytes.toString('utf8'));
  if (snapshot === undefined) snapshot = gitTools.snapshot(root);
  const checkout = handoff ? handoffGit(root, snapshot) : null;
  const tree = snapshot?.fingerprint ?? null;
  const { records, problems } = evidence.readAll(root);
  const command = state.data.verify && state.data.verify !== 'none' ? state.data.verify : null;
  const counts = {};
  for (const severity of stateStore.SEVERITIES) counts[severity] = stateStore.openRisks(state, severity).length;
  const lintResult = includeLint ? lint.lintProject(root) : null;
  const next = firstLine(state.next);
  const status = {
    ...info,
    project: state.data.project || '(unnamed)',
    stage: state.data.stage || '(unset)',
    verify: state.data.verify || '',
    gate: state.data.gate === 'off' || process.env.GODPOWERS_GATE === 'off' ? 'off' : 'on',
    goal: firstLine(state.goal),
    now: firstLine(state.now),
    next,
    git: tree !== null,
    evidence: evidence.statusFor(records, tree, { command }),
    failedReviewRounds: evidence.reviewHistory(records).failedSinceLastPass,
    records: records.length,
    ledgerProblems: problems.filter(p => p.severity === 'error').length,
    ledgerWarnings: problems.filter(p => p.severity === 'warning').length,
    risks: counts,
    lint: lintResult && { errors: lintResult.errors, warnings: lintResult.warnings },
    warnings: [context.legacyNoteWarning(root), next && recordedNextWarning(root, stateBytes, checkout)].filter(Boolean)
  };
  return handoff ? handoffStatus(status, checkout, snapshot, records, command) : status;
}

function handoffGit(root, snapshot) {
  if (!snapshot && !gitTools.isRepo(root)) return { state: 'none', branch: null, head: null, changes: null };
  const ref = gitTools.git(root, ['symbolic-ref', '--quiet', 'HEAD']);
  const name = ref.ok ? ref.stdout.trimEnd() : '';
  const branch = name.startsWith('refs/heads/') ? clip(showPath(name.slice('refs/heads/'.length)), 160) : null;
  const head = gitTools.headCommit(root);
  let state = 'unknown';
  if (head) state = branch ? 'branch' : 'detached';
  else if (branch) state = 'unborn';
  const base = head ? gitTools.headSnapshot(root, head)?.files : state === 'unborn' ? {} : null;
  const paths = gitTools.changedPaths(base, snapshot?.files);
  const changes = paths === null ? null : {
    total: paths.length,
    paths: paths.slice(0, HANDOFF_PATH_LIMIT).map(rel => clip(showPath(rel.replace(/\\/g, '\\\\')), 160))
  };
  return { state, branch, head, changes };
}

function otherTreeCounts(records, tree, command) {
  const counts = { check: 0, review: 0, harden: 0, ship: 0 };
  const ranDeclared = evidence.commandMatcher(command);
  for (const record of records) {
    if (!record.tree || record.tree === tree || record.fp !== evidence.FP_VERSION) continue;
    if (record.kind === 'waive' || (record.kind === 'verify' && ranDeclared(record))) counts.check++;
    if (evidence.ATTEST_KINDS.includes(record.kind)) counts[record.kind]++;
  }
  return counts;
}

function handoffStatus(info, checkout, snapshot, records, command) {
  const ledgerValid = info.ledgerProblems === 0;
  const trusted = Boolean(snapshot) && ledgerValid;
  const { check, review, harden, ship, lastCheck } = info.evidence;
  const changedDuringCheck = trusted && check === 'pass' && Boolean(lastCheck.changedDuringRun);
  const failedReviewRounds = ledgerValid ? info.failedReviewRounds : null;
  const reviewWarning = reviewTools.roundsWarning(failedReviewRounds);
  const warnings = [...info.warnings];
  if (changedDuringCheck) warnings.push('Code changed while the recorded check ran. Verify the current code again.');
  if (reviewWarning) warnings.push(reviewWarning);
  return {
    layout: info.layout,
    project: firstLine(info.project),
    stage: firstLine(info.stage),
    goal: info.goal,
    now: info.now,
    recordedNext: info.next,
    gate: info.gate,
    git: checkout,
    evidence: {
      current: {
        check: trusted && !changedDuringCheck ? check : 'unknown',
        review: trusted ? review : 'unknown',
        harden: trusted ? harden : 'unknown',
        ship: trusted ? ship : 'unknown'
      },
      otherTrees: trusted ? otherTreeCounts(records, snapshot.fingerprint, command) : null,
      ledger: { errors: info.ledgerProblems, warnings: info.ledgerWarnings }
    },
    failedReviewRounds,
    risks: info.risks,
    lint: info.lint,
    warnings
  };
}

function riskSummary(risks) {
  const open = Object.entries(risks).filter(([, n]) => n > 0).map(([severity, n]) => `${n} ${severity}`);
  return open.length ? open.join(', ') : 'none';
}

function checkSummary(info) {
  if (!info.git) return gitTools.isRepo(info.root)
    ? 'unknown (could not fingerprint current code)'
    : 'not a git repo (evidence is not bound to code)';
  const labels = { pass: 'passing', fail: 'FAILING', waived: 'waived', none: 'none' };
  return `${labels[info.evidence.check]} on current code`;
}

function reviewRoundsSummary(failed) {
  return failed > 0 ? `${failed} failed review round(s) since the last pass` : '';
}

function formatStatus(info) {
  const cli = cliCommand();
  if (info.layout === 'none') return `No Godpowers project here. Run \`${cli} init\` (or /god-init).`;
  if (info.layout === 'v6') return `This project uses the Godpowers 6 layout. Run \`${cli} migrate --dry-run\`, then without --dry-run.`;
  const e = info.evidence;
  const lines = [
    `Project: ${plain(info.project)}`,
    `Stage:   ${plain(info.stage)}`,
    `Goal:    ${info.goal || '(not set)'}`,
    `Now:     ${info.now || '-'}`,
    `${NEXT_LABEL}: ${info.next || '-'}`,
    `Checks:  ${checkSummary(info)}${info.verify ? ` (verify: ${plain(info.verify)})` : ''}`,
    `Review:  ${e.review}   Security: ${e.harden}   Ship: ${e.ship}`,
    `Risks:   ${riskSummary(info.risks)}`,
    `Gate:    ${info.gate}`
  ];
  const rounds = reviewRoundsSummary(info.failedReviewRounds);
  if (rounds) {
    lines.push(`Rounds:  ${rounds}`);
    const warning = reviewTools.roundsWarning(info.failedReviewRounds);
    if (warning) lines.push(warning);
  }
  if (info.lint.errors || info.lint.warnings) lines.push(`Lint:    ${info.lint.errors} error(s), ${info.lint.warnings} warning(s): run \`${cli} lint\``);
  if (info.ledgerProblems) lines.push(`Ledger:  ${info.ledgerProblems} invalid or edited record(s)`);
  for (const warning of info.warnings || []) lines.push(`Warning: ${warning}`);
  return lines.join('\n');
}

function formatHandoff(info) {
  if (info.layout !== 'v7') return formatStatus(info);
  const { state, head, branch, changes } = info.git;
  const git = {
    branch: `${branch} at ${head}`,
    detached: `detached at ${head}`,
    unborn: `${branch} before its first commit`,
    none: 'no work tree',
    unknown: 'unknown'
  };
  const { current, otherTrees, ledger } = info.evidence;
  const lines = [
    `Handoff for ${info.project} (${info.stage})`,
    `Goal: ${info.goal || '(not set)'}`,
    `Now: ${info.now || '-'}`,
    `${NEXT_LABEL}: ${info.recordedNext || '-'}`,
    `Git: ${git[state]}`,
    changes ? `Working changes: ${changes.total} changed path${changes.total === 1 ? '' : 's'}` : 'Working changes: unknown'
  ];
  if (changes) {
    for (const rel of changes.paths) lines.push(`  ${rel}`);
    if (changes.total > changes.paths.length) lines.push(`  ${changes.total - changes.paths.length} more`);
  }
  lines.push(
    `Current code evidence: check ${current.check}, review ${current.review}, harden ${current.harden}, ship ${current.ship}`,
    `Other code evidence records: ${otherTrees ? `check ${otherTrees.check}, review ${otherTrees.review}, harden ${otherTrees.harden}, ship ${otherTrees.ship}` : 'unknown'}`,
    `Open risks: ${riskSummary(info.risks)}`,
    `Gate: ${info.gate}`
  );
  const rounds = reviewRoundsSummary(info.failedReviewRounds);
  if (rounds) lines.push(`Rounds: ${rounds}`);
  if (ledger.errors || ledger.warnings) lines.push(`Ledger: ${ledger.errors} integrity error(s), ${ledger.warnings} warning(s)`);
  if (info.lint.errors || info.lint.warnings) lines.push(`Lint: ${info.lint.errors} error(s), ${info.lint.warnings} warning(s)`);
  for (const warning of info.warnings) lines.push(`Warning: ${warning}`);
  return lines.join('\n');
}

/** A short brief for session start context. */
function brief(info) {
  if (info.layout !== 'v7') return '';
  const lines = [
    `Godpowers: ${plain(info.project)} | stage ${plain(info.stage)} | checks ${checkSummary(info)} | open risks: ${riskSummary(info.risks)}`,
    `Goal: ${info.goal || '(not set)'}`,
    `${NEXT_LABEL}: ${info.next || '(not set)'}`
  ];
  if (info.warnings?.includes(NEXT_WARNING)) lines.push(`Warning: ${NEXT_WARNING}`);
  const cli = cliCommand();
  if (!cli.startsWith('npx')) lines.push(`Godpowers CLI: ${cli} (use it for verify, status, record, and gate)`);
  return lines.join('\n');
}

module.exports = { collect, formatStatus, formatHandoff, brief, firstLine };
