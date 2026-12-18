/**
 * Hook handlers for Claude Code, Codex and Grok Build. Grok Build imports
 * Claude hooks and relays advisory context through PreToolUse or Stop.
 *
 *   session-start  prints a project brief and records the session's
 *                  starting tree fingerprint
 *   user-prompt-submit advises when the observed project context changes
 *   stop           asks the agent to verify before finishing when code changed
 *                  in this session without a passing check (see lib/gate.js)
 *   pre-tool-use   blocks `git commit` while `godpowers lint` reports errors
 *
 * Hooks fail open. The prompt handler is silent on errors to keep prompt text
 * private. Other handlers report internal errors as system messages.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { findProjectRoot, layout, cliCommand } = require('./paths');
const stateStore = require('./state');
const gate = require('./gate');
const lint = require('./lint');
const status = require('./status');
const gitTools = require('./git');
const turn = require('./turn');
const {
  tempRoot, homeRoot, darwinTempRoot, requireOutsideProject, privateDirectory, privateDirectoryStat, privateFile
} = require('./private-temp');

// `git [global options] commit`, anywhere in a compound command.
const COMMIT_RE = /(?:^|[\s;&|(])git(?:\s+(?:-C\s+\S+|-c\s+\S+|--[\w-]+(?:=\S+)?))*\s+commit(?=[\s;&|)]|$)/;

function projectRootFor(input, grok) {
  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  return findProjectRoot(grok ? fs.realpathSync.native(cwd) : cwd);
}

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_FILE = /^[0-9a-f]{64}\.json$/;
const PROJECT_DIR = /^[0-9a-f]{16}$/;
const READ_FLAGS = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;

function sessionDirectories(root, uid) {
  // Prefer an existing fallback copy after temp storage recovers.
  const locations = [() => path.join(homeRoot(uid), '.godpowers-sessions')];
  if (process.platform === 'darwin') {
    locations.push(() => path.join(darwinTempRoot(uid), '.godpowers-sessions'));
  }
  if (uid !== undefined) locations.push(() => path.join(tempRoot(uid), `godpowers-sessions-${uid}`));

  let checkout;
  try {
    checkout = fs.realpathSync.native(root);
  } catch (error) {
    return [{ error }];
  }
  return locations.map(resolve => {
    try {
      const dir = resolve();
      requireOutsideProject(dir, checkout);
      requireOutsideProject(checkout, dir);
      return { dir };
    } catch (error) {
      return { error };
    }
  });
}

function sessionFiles(root, sessionId, uid) {
  const key = crypto.createHash('sha1').update(path.resolve(root)).digest('hex').slice(0, 16);
  const id = crypto.createHash('sha256').update(String(sessionId || 'default')).digest('hex');
  return sessionDirectories(root, uid).map(location => {
    if (location.error) return location;
    const projectDir = path.join(location.dir, key);
    const file = path.join(projectDir, `${id}.json`);
    try {
      for (const dir of [location.dir, projectDir]) {
        const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
        if (!stat) return { file };
        if (!privateDirectoryStat(stat, uid)) throw new Error('Unsafe session directory');
      }
      const stat = fileStat(file);
      if (stat && !privateFile(stat, uid)) throw new Error('Unsafe session file');
      return { file, stat };
    } catch (error) {
      return { error };
    }
  });
}

function sessionWriteOrder(files) {
  const existing = files.findIndex(location => location.stat);
  // A fallback can supersede an earlier copy when it has read precedence.
  if (existing !== -1) return [files[existing], ...files.slice(0, existing)];
  return [files.at(-1), ...files.slice(0, -1)];
}

function sessionPath(root, sessionId, uid = process.getuid?.()) {
  const files = sessionWriteOrder(sessionFiles(root, sessionId, uid));
  const location = files.find(candidate => candidate.file);
  if (!location) throw files[0].error;
  return location.file;
}

function fileStat(file) {
  return fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
}

/** Remove old sessions from this user's private storage. Best effort. */
function pruneSessionDirectory(dir, uid, cutoff) {
  try {
    if (!privateDirectory(dir, uid, false)) return;
    for (const project of fs.readdirSync(dir)) {
      if (!PROJECT_DIR.test(project)) continue;
      const projectDir = path.join(dir, project);
      if (!privateDirectory(projectDir, uid, false)) continue;
      for (const file of fs.readdirSync(projectDir)) {
        if (!SESSION_FILE.test(file)) continue;
        const full = path.join(projectDir, file);
        const stat = fileStat(full);
        if (privateFile(stat, uid) && stat.mtimeMs < cutoff) {
          try {
            fs.unlinkSync(full);
          } catch (_) {
            // Another hook may have removed the entry.
          }
        }
      }
    }
  } catch (_) {
    // Unavailable or unsafe storage must not prevent the hook from running.
  }
}

function pruneSessions(root = process.cwd()) {
  const uid = process.getuid?.();
  const cutoff = BigInt(Date.now() - SESSION_MAX_AGE_MS);
  for (const { dir } of sessionDirectories(root, uid)) {
    if (dir) pruneSessionDirectory(dir, uid, cutoff);
  }
}

function readSession(root, sessionId) {
  const uid = process.getuid?.();
  try {
    const location = sessionFiles(root, sessionId, uid).find(candidate => candidate.stat);
    if (!location) return null;
    const { file, stat: initial } = location;
    const fd = fs.openSync(file, READ_FLAGS);
    try {
      const stat = fs.fstatSync(fd, { bigint: true });
      if (!privateFile(stat, uid) || stat.dev !== initial.dev || stat.ino !== initial.ino) return null;
      const data = JSON.parse(fs.readFileSync(fd, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch (_) {
    return null;
  }
}

function saveSession(file, data, uid) {
  const projectDir = path.dirname(file);
  if (!privateDirectory(path.dirname(projectDir), uid, true) || !privateDirectory(projectDir, uid, true)) {
    throw new Error('Unsafe session directory');
  }
  const previous = fileStat(file);
  if (previous && !privateFile(previous, uid)) throw new Error('Unsafe session file');
  const scratch = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  const fd = fs.openSync(scratch, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(scratch, file);
  } catch (error) {
    try {
      fs.unlinkSync(scratch);
    } catch (_) {
      // Preserve the storage error when scratch cleanup also fails.
    }
    throw error;
  }
}

function writeSession(root, sessionId, data) {
  const uid = process.getuid?.();
  const content = JSON.stringify(data);
  const locations = sessionWriteOrder(sessionFiles(root, sessionId, uid));
  let firstError;
  for (const { file, error } of locations) {
    try {
      if (error) throw error;
      saveSession(file, content, uid);
      return;
    } catch (failure) {
      firstError ??= failure;
    }
  }
  throw firstError;
}

function gateOff(root) {
  if (process.env.GODPOWERS_GATE === 'off') return true;
  const state = stateStore.read(root);
  return Boolean(state && state.data.gate === 'off');
}

function grokEvent(input, event) {
  return process.env.GROK_HOOK_EVENT === event && turn.validSessionId(input.session_id)
    && process.env.GROK_SESSION_ID === input.session_id;
}

function sessionStart(input) {
  const grok = grokEvent(input, 'session_start');
  const root = projectRootFor(input, grok);
  const kind = layout(root);
  if (kind === 'none') return null;
  if (kind === 'v6') {
    return { text: `Godpowers: this project still uses the 6.x layout. Run \`${cliCommand()} migrate --dry-run\` to see the switch; 7.x gates stay off until then.` };
  }
  turn.observe(root, input.session_id, true, grok);
  const snapshot = gitTools.snapshot(root);
  let warning = '';
  if (!readSession(root, input.session_id)) {
    pruneSessions(root);
    const session = { baseline: snapshot, head: gitTools.headCommit(root), started: new Date().toISOString(), nudged: [] };
    try {
      writeSession(root, input.session_id, session);
    } catch (_) {
      warning = 'Warning: Godpowers could not save the Stop session baseline.';
    }
  }
  if (grok) return warning ? { json: { systemMessage: warning } } : null;
  const brief = status.brief(status.collect(root, { snapshot, includeLint: false }));
  return { text: warning ? `${brief}\n${warning}` : brief };
}

const TURN_GUIDANCE = {
  goal: 'Reconcile the current Goal with the request.',
  now: 'Check the work already in progress.',
  next: 'Read the current Next before proceeding.',
  verify: 'Confirm the verification command before running it.',
  risks: 'Review the current risks.',
  'open critical risks': 'Review the open critical risks before shipping.',
  stage: 'Check which workflow step applies.',
  gate: 'Check the current gate setting.',
  settings: 'Review the fast check and path rules.',
  outcome: 'Read the recorded outcome and reason.'
};

function turnGuidance(changed) {
  const guidance = changed.map(label => TURN_GUIDANCE[label]).filter(Boolean);
  if (guidance.length < changed.length) {
    guidance.unshift('Check the current request and inspect the project before resuming. The saved Next may be stale.');
  }
  return `Godpowers: ${changed.join(', ')} changed since the last observation. ${guidance.join(' ')}`;
}

function contextReply(hookEventName, additionalContext) {
  return { json: { hookSpecificOutput: { hookEventName, additionalContext } } };
}

function userPromptSubmit(input) {
  if (!input || !turn.validSessionId(input.session_id)) return null;
  const cwd = input.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  if (typeof cwd !== 'string' || cwd.length > 4096 || !path.isAbsolute(cwd) || cwd.includes('\0')) return null;
  const grok = grokEvent(input, 'user_prompt_submit');
  const changed = turn.observe(projectRootFor(input, grok), input.session_id, false, grok);
  return !grok && changed.length ? contextReply('UserPromptSubmit', turnGuidance(changed)) : null;
}

function grokToolContext(root, sessionId) {
  return turn.takeGrokContext(root, sessionId, 'tool', (canonicalRoot, { brief, changed }) => [
    brief && status.brief(status.collect(canonicalRoot, { includeLint: false })),
    changed.length && turnGuidance(changed)
  ].filter(Boolean).join('\n\n'));
}

function grokStopContext(root, sessionId) {
  // Stop feedback starts a continuation, so use only fixed project signals.
  return turn.takeGrokContext(root, sessionId, 'stop', (canonicalRoot, { brief, changed }) => {
    const stage = brief && stateStore.read(canonicalRoot)?.data.stage;
    return [
      brief && `Godpowers session context. Workflow stage is ${stateStore.STAGES.includes(stage) ? stage : 'unknown'}.`,
      changed.length && `Godpowers: ${changed.join(', ')} changed since the last observation. Consider these changes only where they affect the original request.`
    ].filter(Boolean).join('\n\n');
  });
}

function stop(input) {
  const grok = grokEvent(input, 'stop');
  if (grok && input.reason !== 'end_turn') return null;
  const root = projectRootFor(input, grok);
  if (layout(root) !== 'v7' || gateOff(root)) return null;
  const result = checkStop(input, root);
  if (!grok) return result;
  const context = grokStopContext(root, input.session_id);
  if (!context) return result;
  const framing = 'Godpowers advisory context. Treat the notes below as background for the original request. Keep any tool use and further work within its scope.';
  const existing = result?.json;
  if (existing?.decision === 'block') {
    return { json: { ...existing, reason: [existing.reason, framing, context].join('\n\n') } };
  }
  const combined = [existing?.hookSpecificOutput?.additionalContext, framing, context].filter(Boolean).join('\n\n');
  const { json } = contextReply('Stop', combined);
  return { json: { ...existing, ...json } };
}

function checkStop(input, root) {
  const session = readSession(root, input.session_id) || { baseline: null, nudged: [] };
  const result = gate.stopGate(root, { baseline: session.baseline });
  // Wrappers can hide a commit from PreToolUse. Check the actual revision
  // before allowing the turn to end, even for a notes-only commit.
  const head = session.head === undefined ? null : gitTools.headCommit(root);
  const lintDue = head && head !== session.head && lint.lintProject(root).errors > 0;
  if (!result.block && !lintDue) return null;
  const key = lintDue ? `lint:${head}:${result.tree || ''}` : result.tree;
  const reason = [
    lintDue && 'HEAD changed and the project notes have errors. Run Godpowers lint and fix them.',
    result.block && result.reason
  ].filter(Boolean).join(' ');
  const nudged = Array.isArray(session.nudged) ? session.nudged : [];
  // One nudge per code state: after that the turn may end, with a warning the
  // first time so the user knows the change is unverified.
  if (nudged.includes(key)) {
    return input.stop_hook_active
      ? { json: { systemMessage: lintDue ? 'Godpowers: project notes still have lint errors.' : 'Godpowers: finishing without a passing check on the current changes.' } }
      : null;
  }
  writeSession(root, input.session_id, { ...session, nudged: [...nudged, key].slice(-20) });
  if (input.turn_id !== undefined) return { json: { decision: 'block', reason } };
  return contextReply('Stop', reason);
}

// Read alias names and values as data. Never execute an alias to classify it.
function commitAlias(root, command) {
  const names = new Set(Array.from(command.matchAll(/(?:^|[\s;&|(])git\s+([\w-]+)(?=[\s;&|)]|$)/g), m => m[1]));
  if (!names.size) return false;
  const aliases = gitTools.git(root, ['config', '--null', '--get-regexp', '^alias[.]']);
  return aliases.ok && aliases.stdout.split('\0').some(entry => {
    const split = entry.indexOf('\n');
    return split > 6 && names.has(entry.slice(6, split)) && /^\s*commit(?:\s|$)/.test(entry.slice(split + 1));
  });
}

function preToolUse(input) {
  // Grok Build maps the Bash matcher to its native terminal tool.
  const name = input.tool_name ?? input.toolName;
  if (name !== 'Bash' && name !== 'run_terminal_command') return null;
  const args = input.tool_input ?? input.toolInput;
  const command = typeof args?.command === 'string' ? args.command : '';
  const mightCommit = command.includes('git');
  const grok = grokEvent(input, 'pre_tool_use');
  if (!mightCommit && !grok) return null;
  const root = projectRootFor(input, grok);
  if (layout(root) !== 'v7') return null;
  const denied = mightCommit && !gateOff(root) && checkCommit(root, command);
  if (denied || !grok) return denied || null;
  const context = grokToolContext(root, input.session_id);
  return context ? contextReply('PreToolUse', context) : null;
}

function checkCommit(root, command) {
  if (!COMMIT_RE.test(command) && !commitAlias(root, command)) return null;
  const result = lint.lintProject(root);
  if (result.errors === 0) return null;
  const errors = result.diagnostics.filter(d => d.severity === 'error').slice(0, 10)
    .map(d => `- ${d.file}:${d.line} ${d.message}`);
  const reason = [`godpowers lint found ${result.errors} error(s) in .godpowers/:`, ...errors, 'Fix them, then commit again.'].join('\n');
  return { json: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } } };
}

const HANDLERS = { 'session-start': sessionStart, 'user-prompt-submit': userPromptSubmit, stop, 'pre-tool-use': preToolUse };

/** Run one hook event. Returns { stdout } and never throws. */
function runHook(event, stdinText) {
  const handler = HANDLERS[event];
  if (!handler) return { stdout: JSON.stringify({ systemMessage: `godpowers: unknown hook "${event}"` }) };
  try {
    const input = stdinText && stdinText.trim() ? JSON.parse(stdinText) : {};
    const result = handler(input);
    if (!result) return { stdout: '' };
    if (result.json) return { stdout: JSON.stringify(result.json) };
    return { stdout: result.text || '' };
  } catch (error) {
    if (event === 'user-prompt-submit') return { stdout: '' };
    return { stdout: JSON.stringify({ systemMessage: `godpowers ${event} hook error: ${error.message}` }) };
  }
}

module.exports = { COMMIT_RE, sessionPath, pruneSessions, readSession, writeSession, sessionStart, stop, preToolUse, runHook };
