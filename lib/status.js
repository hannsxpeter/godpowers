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
const risk = require('./risk');
const inspection = require('./inspection');
const links = require('./coverage-links');
const projectMemory = require('./project-memory');
const impact = require('./impact');
const { plain, showPath } = require('./policy');
const context = require('./context');
const { localGit } = require('./turn');

const HANDOFF_PATH_LIMIT = 12;
const MAX_STATE_BLOB_BYTES = 64 * 1024;
const GIT_OBJECT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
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

function noParentState(root, head, statePath) {
  // A raw commit header retains the parent ID even at a shallow boundary.
  const commit = localOutput(root, ['cat-file', 'commit', head], MAX_STATE_BLOB_BYTES);
  if (!commit) return false;
  const [tree, second] = commit.toString('ascii').split('\n', 2);
  if (!tree.startsWith('tree ') || !GIT_OBJECT_ID.test(tree.slice(5))) return false;
  if (second?.startsWith('author ')) return true;
  if (!second?.startsWith('parent ')) return false;
  const parent = second.slice(7);
  if (!GIT_OBJECT_ID.test(parent)) return false;
  const entry = localOutput(root, ['ls-tree', '-z', '--end-of-options', parent, '--', statePath]);
  return entry?.length === 0;
}

function stateAtHead(root, stateBytes, checkout) {
  if (stateBytes.length > MAX_STATE_BLOB_BYTES) return 'unknown';
  const head = checkout ? checkout.head
    : localOutput(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])?.toString().trim();
  if (!GIT_OBJECT_ID.test(head)) return 'unknown';
  const statePath = `./${DIR}/STATE.md`;
  const atHead = localOutput(root, ['cat-file', 'blob', `${head}:${statePath}`], MAX_STATE_BLOB_BYTES);
  if (!atHead) return 'unknown';
  if (!atHead.equals(stateBytes)) return 'different';
  // A first-parent comparison proves one later commit without walking history.
  const parentRead = localGit(root, ['cat-file', 'blob', `${head}^:${statePath}`], MAX_STATE_BLOB_BYTES);
  if (!parentRead.error && parentRead.status === 0) {
    return parentRead.stdout.equals(stateBytes) ? 'stale' : 'at-head';
  }
  if (!parentRead.error && parentRead.status === 128 && noParentState(root, head, statePath)) return 'at-head';
  return 'unknown-parent';
}

function collect(root, { handoff = false, snapshot, includeLint = true, base, proposedPaths = [] } = {}) {
  const kind = layout(root);
  const info = { root, layout: kind };
  if (kind !== 'v7') return handoff ? { layout: kind } : info;
  const stateBytes = fs.readFileSync(projectFiles(root).state);
  const state = stateStore.parse(stateBytes.toString('utf8'));
  if (snapshot === undefined) snapshot = gitTools.snapshot(root);
  const checkout = handoff ? handoffGit(root, snapshot) : null;
  const tree = snapshot?.fingerprint ?? null;
  const ledger = evidence.readAll(root, { inspect: handoff || includeLint });
  const { records, problems } = ledger;
  const command = state.data.verify && state.data.verify !== 'none' ? state.data.verify : null;
  const counts = {};
  for (const severity of stateStore.SEVERITIES) counts[severity] = stateStore.openRisks(state, severity).length;
  const parsed = handoff ? projectMemory.read(root) : undefined;
  const plan = handoff ? links.readPlan(root, { decisionIds: new Set(parsed.decisions.map(d => d.id)) }) : undefined;
  const lintResult = includeLint ? lint.lintProject(root, { plan, ledger, parsed }) : null;
  const next = firstLine(state.next);
  const stateRelation = handoff || next ? stateAtHead(root, stateBytes, checkout) : 'unknown';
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
    warnings: [context.legacyNoteWarning(root), next && stateRelation === 'stale' && NEXT_WARNING].filter(Boolean)
  };
  if (!handoff) return status;
  const comparison = gitTools.baseFor(root, base);
  // Both consumers must see the same paths, including the same failed read.
  let paths, failure;
  function listChanges() {
    if (failure) throw failure;
    try { return paths ??= gitTools.changedSince(root, comparison.sha); }
    catch (error) { failure = error; throw error; }
  }
  const { tier } = risk.classify(root, { base: comparison, listChanges, state });
  const details = inspection.inspect({ state, base: comparison, tree, records, problems, status: status.evidence }, tier, command);
  const ledgerValid = !status.ledgerProblems;
  const memory = projectMemory.collect({ root, records: ledgerValid ? records : [], snapshot, parsed });
  const review = details.workflow.review;
  const eligible = status.evidence.review === 'pass' && !details.workflow.reason && (!review.mode || review.status === 'pass');
  const coverage = links.coverage(plan, { records, tree, files: snapshot?.files, ledgerValid, reviewRequired: review.required,
    reviewRecord: eligible ? status.evidence.last.review : null });
  const changes = impact.collect({ root, snapshot, base: comparison, proposedPaths, plan, memory, listChanges });
  return handoffStatus(status, checkout, snapshot, records, command, state, stateRelation, {
    tree, tier, base: comparison, ...details, handoff: state.handoff.value, coverage, memory, impact: changes
  });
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

function handoffOutcome(summary, state, stateRelation, { changedDuringCheck, reviewWarning }) {
  const { git, evidence: { current, ledger }, risks, lint, gate } = summary;
  const saved = state.outcome;
  const { verify: command } = state.data;
  const hasCheck = typeof command === 'string' && command.trim() && command !== 'none';
  const confirm = 'Compare the latest request with the current project before resuming.';
  const verify = 'Inspect the declared check and confirm current verification.';
  const result = (status, reason, nextAction = confirm, source = 'derived') => ({ status, reason, nextAction, source });

  if (risks.critical) return result('blocked', 'A critical risk is open.', 'Inspect the open critical risk before continuing.');
  if (ledger.errors) return result('unknown', 'The evidence ledger has integrity errors.', 'Inspect the ledger with lint.');
  if (lint?.errors || stateStore.validate(state).some(diagnostic => diagnostic.severity === 'error')) {
    return result('unknown', 'Project lint found errors.', 'Inspect the project diagnostics with lint.');
  }
  if (saved.diagnostics.length) return result('unknown', 'STATE.md has invalid outcome fields.', 'Inspect the handoff fields with lint.');
  if (reviewWarning) return result('blocked', 'The review round limit was reached.', 'Inspect the failed rounds and reassess the approach.');
  const failed = Object.keys(current).find(kind => current[kind] === 'fail' && (kind !== 'check' || hasCheck));
  if (failed) {
    const names = { check: 'The declared check', review: 'Review', harden: 'Security hardening', ship: 'The ship record' };
    return result('blocked', `${names[failed]} failed on the current code.`, 'Inspect the failed evidence before continuing.');
  }
  if (stateRelation === 'stale') return result('unknown', 'The saved STATE.md predates HEAD.');

  const reason = firstLine(evidence.redact(String(saved.reason ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')));
  if (saved.status === 'blocked') {
    return result('blocked', reason || 'A blocker was recorded in STATE.md.', 'Confirm what is blocking progress before resuming.', 'recorded');
  }
  if (saved.status === 'waiting-user') {
    return result('waiting-user', reason || 'STATE.md records a pending user decision.', 'Confirm which decision is pending and ask the user for it.', 'recorded');
  }
  if (saved.status === 'unknown') return result('unknown', reason || 'The saved outcome is unknown.', confirm, 'recorded');

  if (stateRelation === 'unknown-parent') return result('unknown', 'Could not verify STATE.md at the previous commit.');
  if (git.state === 'none') return result('unknown', 'There is no Git work tree for binding evidence.');
  if (!git.head || !git.changes) return result('unknown', 'The code comparison against HEAD is unavailable.');
  if (git.changes.total) return result('unknown', 'The working code differs from HEAD.', 'Inspect the working changes and their evidence.');
  if (stateRelation !== 'at-head') return result('unknown', 'The saved STATE.md could not be matched to HEAD.');
  if (gate === 'off') return result('unknown', 'The workflow gate is disabled.');
  if (!hasCheck) return result('unknown', 'STATE.md declares no automated check.', 'Confirm what verification the task needs.');
  if (changedDuringCheck) return result('unknown', 'Code changed while the declared check ran.', verify);
  if (current.check === 'waived') return result('unknown', 'The declared check was waived.', 'Inspect the waiver and confirm what verification is needed.');
  if (current.check !== 'pass') return result('unknown', 'No declared check passed on the current code.', verify);

  const pending = inspection.pendingStage(summary.workflow);
  if (pending) return result('blocked', pending.reason, pending.action);
  const done = state.data.stage === 'done';
  if (done || state.data.stage === 'ship') {
    const required = risk.requirements(summary.tier);
    if (required.review && current.review !== 'pass') {
      return result('blocked', 'No independent review covers the current code.', 'Run /god-review on the current code.');
    }
    if (required.harden && current.harden !== 'pass') {
      return result('blocked', 'No security pass covers the current code.', 'Run /god-harden on the current code.');
    }
  }
  const status = done ? 'complete' : 'ready';
  if (saved.status && saved.status !== status) {
    return result('unknown', 'The saved outcome conflicts with the saved stage.', 'Confirm the current stage before resuming.');
  }
  const derivedReason = done ? 'The saved stage is done and the declared check passed on the current code.'
    : 'The declared check passed on the current code.';
  const nextAction = done ? 'Confirm the completed task against the latest request.' : confirm;
  return saved.status ? result(status, reason || derivedReason, nextAction, 'recorded') : result(status, derivedReason, nextAction);
}

function handoffStatus(info, checkout, snapshot, records, command, state, stateRelation, details) {
  const ledgerValid = info.ledgerProblems === 0;
  const trusted = Boolean(snapshot) && ledgerValid;
  const { check, review, harden, ship, lastCheck } = info.evidence;
  const changedDuringCheck = trusted && check === 'pass' && Boolean(lastCheck.changedDuringRun);
  const failedReviewRounds = ledgerValid ? info.failedReviewRounds : null;
  const reviewWarning = reviewTools.roundsWarning(failedReviewRounds);
  const warnings = [...info.warnings];
  if (changedDuringCheck) warnings.push('Code changed while the recorded check ran. Verify the current code again.');
  if (reviewWarning) warnings.push(reviewWarning);
  const summary = {
    ...details,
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
  const outcome = handoffOutcome(summary, state, stateRelation, { changedDuringCheck, reviewWarning });
  return { ...summary, outcome };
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
    `Outcome: ${info.outcome.status} (${info.outcome.source}). ${info.outcome.reason}`,
    `Suggested next action: ${info.outcome.nextAction}`,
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
  lines.push(...inspection.lines(info));
  for (const key of ['review', 'harden']) {
    if (info.workflow[key].required && !info.workflow[key].mode && current[key] !== 'pass') lines.push('Required ' + key + ' is outstanding.');
  }
  for (const item of info.handoff?.assignments || []) lines.push('Slice ' + item.slice + ' belongs to ' + item.owner);
  for (const block of [links.formatCoverage(info.coverage), projectMemory.formatMemory(info.memory), impact.formatImpact(info.impact)]) {
    if (block) lines.push(block);
  }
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
