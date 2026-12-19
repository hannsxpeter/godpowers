// Explain decisions already made by statusFor. Never elect a fallback pass.
const evidence = require('./evidence');
const council = require('./council');
const risk = require('./risk');

function detail(code, record, reason) {
  const id = record?.id;
  return { code, recordId: typeof id === 'string' && /^ev_[a-z0-9]{1,40}_[a-f0-9]{6}$/.test(id) ? id : null, reason };
}

function explain(context, command) {
  const { records, problems, tree, status } = context;
  const damaged = problems.some(p => p.severity === 'error');
  const result = {};
  for (const key of ['check', ...evidence.ATTEST_KINDS]) {
    const record = key === 'check' ? status.lastCheck : status.last[key];
    if (damaged || !tree) result[key] = detail('unreadable', null, damaged ? 'The ledger has integrity errors.' : 'No current fingerprint.');
    else if (!record) result[key] = detail('absent', null, 'No matching record.');
    else if (key === 'check' && record.changedDuringRun) result.check = detail('ineligible', record, 'Code changed during verification.');
    else result[key] = detail(status[key], record, 'Recorded on the current code.');
  }
  if (damaged || !tree) return result;
  const matches = evidence.commandMatcher(command);
  for (const record of records) {
    const key = evidence.ATTEST_KINDS.includes(record.kind) ? record.kind : 'check';
    if (key === 'check' && record.kind !== 'waive' && !matches(record)) {
      if (record.kind === 'verify' && record.tree === tree && !record.cmd && result.check.code === 'absent') {
        result.check = detail('ineligible', record, 'The check lacks a command identity.');
      }
      continue;
    }
    if (status[key] !== 'none') continue;
    if (record.tree === tree && record.fp === evidence.FP_VERSION) {
      const missing = key === 'review' && !evidence.buildersOf(record).length;
      result[key] = detail('ineligible', record, missing
        ? 'The review lacks valid builder identities. A fresh independent review is required.'
        : 'The recorded identities are ineligible.');
    } else if (result[key].code !== 'ineligible') {
      result[key] = detail('stale', record, 'The record does not match the current fingerprint.');
    }
  }
  return result;
}

function inspect(context, tier, command) {
  const required = risk.requirements(tier);
  const workflow = council.completion({ ...context, required });
  return { workflow, evidenceDetails: explain(context, command) };
}

function pendingStage(workflow) {
  if (!workflow.active) return null;
  if (workflow.reason) return { reason: workflow.reason, action: 'Reconcile the saved handoff and its base with the current work.' };
  for (const stage of ['review', 'harden']) {
    const item = workflow[stage];
    if (!item.mode || item.status === 'pass') continue;
    if (item.status === 'blocked') return { reason: item.reason, action: 'Inspect the conflicting round and its evidence.' };
    if (!item.prerequisites.checkId) return { reason: 'A fresh project check is required.', action: 'Verify the current code before the requested round.' };
    if (item.reason === 'audit-needs-review') return { reason: 'The audit needs a prior review on this base.', action: 'Run /god-review on the current code.' };
    const flags = { standard: '', council: ' --council', deep: ' --council --deep' };
    return { reason: 'A requested ' + stage + ' round is outstanding.', action: 'Run /god-' + stage + flags[item.mode] + ' on the current code.' };
  }
  return null;
}

function lines({ evidenceDetails, workflow }) {
  const notes = [];
  const stale = [];
  for (const [key, item] of Object.entries(evidenceDetails || {})) {
    if (item.code === 'ineligible') notes.push(key + ' ineligible. ' + item.reason);
    if (item.code === 'stale') stale.push(key);
  }
  if (stale.length) notes.push('Earlier evidence for ' + stale.join(', ') + ' is stale.');
  if (workflow?.active) {
    if (workflow.reason) notes.push('Workflow blocked (' + workflow.reason + ')');
    for (const key of ['review', 'harden']) {
      const item = workflow[key];
      if (item.mode) notes.push([key, item.mode, item.status, '(' + item.reason + ')'].join(' '));
    }
  }
  return notes;
}

module.exports = { inspect, pendingStage, lines };
