/** Trace impact with literal links from the plan and project memory. */
const gitTools = require('./git');
const { hashOf, inspectPath, literalPath } = require('./project-memory');

const MAX_PATHS = 40;
const MAX_LINKS = 12;
const PATH_FIELDS = ['files', 'tests', 'docs'];
const MESSAGES = {
  'plan-unavailable': 'Requirement links are unavailable.',
  'plan-links-incomplete': 'Some requirement links need inspection in PLAN.md.',
  'memory-links-incomplete': 'Some decision links need inspection in DECISIONS.md.',
  'base-unavailable': 'A comparison base is unavailable.',
  'comparison-unreadable': 'Git could not list or classify changes against the comparison base.',
  'comparison-incomplete': 'Some changes could not be classified from the available snapshots.',
  'unsafe-actual-path': 'Some changed paths could not be safely inspected.',
  'uncertain-renames': 'Added and deleted paths may be related. Renames are uncertain.',
  'path-limit': 'The actual path list was shortened.',
  'link-limit': 'Some link lists were shortened.'
};

function validateProposedPaths(root, paths) {
  if (!Array.isArray(paths) || paths.length > MAX_PATHS) throw new Error(`Use at most ${MAX_PATHS} --proposed-path values.`);
  const unique = [...new Set(paths)];
  for (const rel of unique) {
    if (!['file', 'missing'].includes(inspectPath(root, rel).state)) {
      throw new Error('--proposed-path needs a literal project-relative file path without links or traversal.');
    }
  }
  return unique;
}

function group(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}

function indexLinks(plan, memory) {
  const byPath = new Map();
  const byDecision = new Map();
  const memoryPaths = new Map();
  for (const req of plan?.requirements ?? []) {
    const paths = Object.fromEntries(PATH_FIELDS.map(field => [field, (req[field] ?? []).filter(literalPath)]));
    const links = { ...req, ...paths };
    for (const field of PATH_FIELDS) {
      for (const rel of links[field]) group(byPath, rel, { req: links, field });
    }
    for (const id of links.decisions ?? []) group(byDecision, id, links);
  }
  for (const decision of memory?.decisions ?? []) {
    for (const rel of Object.keys(decision.paths)) group(memoryPaths, rel, decision.id);
  }
  return { byPath, byDecision, memoryPaths };
}

function describePath(rel, change, hash, index, diagnostics) {
  const cap = list => {
    if (list.length > MAX_LINKS) diagnostics.add('link-limit');
    return list.slice(0, MAX_LINKS);
  };
  const direct = new Map();
  const decisions = new Set(index.memoryPaths.get(rel));
  for (const { req, field } of index.byPath.get(rel) ?? []) {
    group(direct, req, field);
    for (const id of req.decisions ?? []) decisions.add(id);
  }
  const possible = new Map();
  for (const id of decisions) {
    for (const req of index.byDecision.get(id) ?? []) {
      if (!direct.has(req)) group(possible, req, id);
    }
  }
  const link = ([req, via]) => ({
    requirement: req.id, via: cap(via), decisions: cap(req.decisions ?? []), tests: cap(req.tests ?? []), docs: cap(req.docs ?? [])
  });
  return {
    path: rel, change, hash, direct: cap([...direct]).map(link), possible: cap([...possible]).map(link),
    decisions: cap([...decisions])
  };
}

function actualPaths(root, base, snapshot, index, diagnostics, listChanges) {
  if (!base) {
    diagnostics.add('base-unavailable');
    return null;
  }
  let paths, before;
  try {
    if (!hashOf({ sha: base.sha }, 'sha')) throw new Error('Invalid base');
    before = gitTools.headSnapshot(root, base.sha);
    if (!before) throw new Error('Unavailable base');
    paths = listChanges(root, base.sha);
  } catch (_) {
    diagnostics.add('comparison-unreadable');
    return null;
  }
  const after = snapshot?.files;
  if (!before.files || !after) diagnostics.add('comparison-incomplete');
  if (paths.length > MAX_PATHS) diagnostics.add('path-limit');

  const result = [];
  for (const rel of paths.slice(0, MAX_PATHS)) {
    const { state } = inspectPath(root, rel);
    if (state !== 'file' && state !== 'missing') {
      diagnostics.add('unsafe-actual-path');
      continue;
    }
    const oldHash = hashOf(before.files, rel);
    const hash = hashOf(after, rel);
    let change = 'unknown';
    if (before.files && after) {
      if (oldHash && state === 'missing' && !Object.hasOwn(after, rel)) change = 'deleted';
      else if (hash && state === 'file' && (oldHash || !Object.hasOwn(before.files, rel))) change = oldHash ? 'modified' : 'added';
    }
    if (change === 'unknown') diagnostics.add('comparison-incomplete');
    result.push(describePath(rel, change, state === 'file' ? hash : null, index, diagnostics));
  }
  if (result.some(file => file.change === 'deleted') && result.some(file => file.change === 'added')) diagnostics.add('uncertain-renames');
  return result;
}

function collect({ root, snapshot, base, proposedPaths = [], plan, memory, listChanges = gitTools.changedSince }) {
  const diagnostics = new Set();
  const paths = validateProposedPaths(root, proposedPaths);
  if (!plan || plan.available === false) diagnostics.add('plan-unavailable');
  else if (plan.diagnostics?.length) diagnostics.add('plan-links-incomplete');
  if (memory?.diagnostics?.length) diagnostics.add('memory-links-incomplete');
  const index = indexLinks(plan, memory);
  const proposed = paths.map(rel => describePath(rel, 'proposed', hashOf(snapshot?.files, rel), index, diagnostics));
  const actual = actualPaths(root, base, snapshot, index, diagnostics, listChanges);
  return { base: hashOf({ sha: base?.sha }, 'sha'), proposed, actual, diagnostics: [...diagnostics] };
}

function pathLines(entry) {
  const { path, change, direct, possible, decisions } = entry;
  const lines = [`  ${JSON.stringify(path)} (${change})${direct.length || possible.length || decisions.length ? '' : ' unlinked'}`];
  for (const [strength, links] of [['direct', direct], ['possible', possible]]) {
    for (const { requirement, via, tests, docs } of links.slice(0, 3)) {
      const testList = tests.length ? `; tests ${tests.slice(0, 3).map(rel => JSON.stringify(rel)).join(', ')}` : '';
      const docList = docs.length ? `; docs ${docs.slice(0, 3).map(rel => JSON.stringify(rel)).join(', ')}` : '';
      lines.push(`    ${requirement} (${strength} via ${via.join(', ')})${testList}${docList}`);
    }
    if (links.length > 3) lines.push(`    ${links.length - 3} more ${strength} links in JSON.`);
  }
  if (decisions.length) lines.push(`    Decisions: ${decisions.join(', ')}`);
  return lines;
}

function formatImpact({ base, proposed, actual, diagnostics }) {
  const lines = [];
  if (proposed.length) lines.push('Proposed impact', ...proposed.slice(0, 8).flatMap(pathLines));
  if (proposed.length > 8) lines.push(`  ${proposed.length - 8} more proposed paths in JSON.`);
  if (actual === null) lines.push('Actual impact unavailable.');
  else {
    lines.push(`Actual impact since ${base.slice(0, 7)}`, ...actual.slice(0, 8).flatMap(pathLines));
    if (!actual.length && !diagnostics.some(code => ['unsafe-actual-path', 'comparison-incomplete'].includes(code))) {
      lines.push('  No changed paths.');
    }
    if (actual.length > 8) lines.push(`  ${actual.length - 8} more actual paths in JSON.`);
  }
  return [...lines, ...diagnostics.map(code => `  ${MESSAGES[code]}`)].join('\n');
}

module.exports = { collect, formatImpact, validateProposedPaths };
