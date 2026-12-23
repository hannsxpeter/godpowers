/**
 * Evidence ledger: `.godpowers/evidence.jsonl`.
 *
 * Only the CLI writes this file. Each line is one record bound to the
 * fingerprint of the code it describes, and chained to the previous record by
 * digest so casual hand edits are detectable. The chain is tamper-evident, not
 * tamper-proof: anyone who can rewrite the file can recompute it. Chain breaks
 * from merging two branches are expected and reported as warnings.
 *
 * Record kinds:
 *   verify  a command that was actually executed, with its exit code
 *   waive   an explicit statement that no automated check covers this code
 *   review, harden, ship   attested outcomes of those stages (pass or fail)
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const { projectFiles } = require('./paths');
const gitTools = require('./git');
const { validateCovers, currentCovers } = require('./coverage-links');
const council = require('./council');
const { hasDuplicateKeys } = require('./json-keys');

const KINDS = ['verify', 'waive', 'review', 'harden', 'ship'];
const ATTEST_KINDS = ['review', 'harden', 'ship'];
const TREE_PATTERN = /^[0-9a-f]{64}$/;
const NO_TREE = 'could not fingerprint the Git worktree. Check Git access and temporary storage before retrying.';
const RERUN_REVIEW = 'If you have no valid fingerprint from before that round, rerun the review or audit before recording a pass.';
// Bumped whenever the fingerprint algorithm changes, so old records never
// match new fingerprints by accident.
const FP_VERSION = 1;
const TAIL_CHARS = 3000;
const MAX_FAILED_TESTS = 20;
const MAX_FAILED_TEST_CHARS = 200;
const MAX_FAILURE_LINES = 1000;
const MAX_LINE_CHARS = 1024;
const DEFAULT_TIMEOUT_SECONDS = 900;
const MAX_TIMEOUT_SECONDS = 24 * 60 * 60;
const EXIT_GRACE_MS = 500;

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).filter(key => value[key] !== undefined).sort()
    .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

function digestOf(record) {
  const { digest, ...rest } = record;
  return `sha256:${crypto.createHash('sha256').update(canonical(rest), 'utf8').digest('hex')}`;
}

// name = value, where the value is quoted (in full, spaces included) or one word.
const SECRET_ASSIGNMENT = /((?:api[_-]?key|token|secret|password|passwd|aws_secret_access_key)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])+"|'(?:\\.|[^'\\])+'|["']?[^\s"',;]{6,})/gi;

/** Mask common secret shapes before output lands on disk. Not exhaustive. */
function redact(text) {
  return String(text == null ? '' : text)
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[redacted private key]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '[redacted]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{16,}/g, '[redacted]')
    .replace(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{10,}/g, '[redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, '[redacted]')
    .replace(/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\bnpm_[A-Za-z0-9]{30,}/g, '[redacted]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s@/]+@/gi, '$1[redacted]@')
    .replace(/\bAIza[A-Za-z0-9_-]{35}/g, '[redacted]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]{10,}=*/g, '$1[redacted]')
    .replace(/(Authorization["']?\s*[:=]\s*["']?Basic\s+)[A-Za-z0-9._~+/-]{6,}=*/gi, '$1[redacted]')
    .replace(SECRET_ASSIGNMENT, (found, prefix) => {
      const quote = /^["']/.exec(found.slice(prefix.length));
      return `${prefix}${quote ? quote[0] : ''}[redacted]${quote ? quote[0] : ''}`;
    });
}

/**
 * The machine-local key: 32 random bytes in hex at `$GODPOWERS_HOME/local.key`
 * (default `~/.godpowers`). It never leaves this machine, is not in the repo,
 * and signs the verify records this machine ran, so a record that arrived
 * with a clone or a merge is never taken for one it ran itself.
 */
const KEY_FILE = 'local.key';
const KEY_PATTERN = /^[0-9a-f]{64}$/;

function homeDir() {
  if (process.env.GODPOWERS_HOME) return path.resolve(process.env.GODPOWERS_HOME);
  const home = os.homedir();
  return home ? path.join(home, '.godpowers') : null;
}

/** The key if the file is ours, private, a regular file, and well formed; else null. Never throws. */
function readKey(file) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return null;
    if (process.platform !== 'win32') {
      if (stat.mode & 0o077) return null;
      if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) return null;
    }
    const text = fs.readFileSync(file, 'utf8').trim();
    return KEY_PATTERN.test(text) ? text : null;
  } catch (_) {
    return null;
  }
}

/**
 * The local key, or null when there is none to trust. With `create`, a
 * missing key is made (directory 0700, file 0600, exclusive create). Any
 * failure gives null, and callers then run checks without reuse.
 */
function localKey({ create = false } = {}) {
  try {
    const dir = homeDir();
    if (!dir) return null;
    const file = path.join(dir, KEY_FILE);
    const existing = readKey(file);
    if (existing || !create) return existing;
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      try {
        fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error.code !== 'EEXIST') return null;
      }
    }
    // Another process may have won the race and still be writing its key.
    for (let attempt = 0; attempt < 5; attempt++) {
      const key = readKey(file);
      if (key) return key;
      sleep(20);
    }
    return null;
  } catch (_) {
    return null;
  }
}

/** HMAC over a record's fields (all but `digest` and `local`) and the exact, unredacted command. */
function localTag(key, record, command) {
  const { digest, local, ...rest } = record;
  return crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(canonical({ record: rest, command: String(command) }), 'utf8').digest('hex');
}

const TAG_PATTERN = /^[0-9a-f]{64}$/;
const IDENTITY_PATTERN = /^(?:sha256|hmac):[0-9a-f]{64}$/;

/** Constant-time equality of two signatures; anything that is not 64 lowercase hex digits is never equal. */
function sameTag(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !TAG_PATTERN.test(a) || !TAG_PATTERN.test(b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * The identity of the exact command, for matching a verify record to the
 * declared check. The stored `command` is redacted, so two commands that differ
 * only in a secret share it; the identity tells them apart. Without secret
 * shapes it is `sha256:<hex>` of the command, which any machine computes. With
 * them it is `hmac:<hex>` keyed by the machine-local key (so the secret cannot
 * be guessed from the ledger), or null when there is no key.
 */
function commandIdentity(command, { key } = {}) {
  const exact = String(command);
  if (redact(exact) === exact) return `sha256:${crypto.createHash('sha256').update(exact, 'utf8').digest('hex')}`;
  if (!key) return null;
  return `hmac:${crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(canonical({ command: exact }), 'utf8').digest('hex')}`;
}

/**
 * A test `record => boolean` for "this verify record ran `command`". A record
 * counts only through its `cmd` identity: a record without one (written by
 * 7.0, which kept only the redacted text) or with a null or malformed one
 * never does, and a command with secrets needs this machine's key. With no
 * command (nothing declared, or `none`) any record with a well-formed identity
 * counts. `key` is read from the machine when not given.
 */
function commandMatcher(command, { key } = {}) {
  const hasCommand = Boolean(command) && command !== 'none';
  const exact = hasCommand ? String(command) : '';
  const secret = hasCommand && redact(exact) !== exact;
  const identity = hasCommand ? commandIdentity(exact, { key: secret && key === undefined ? localKey() : key }) : null;
  return record => {
    if (typeof record.cmd !== 'string' || !IDENTITY_PATTERN.test(record.cmd)) return false;
    return !hasCommand || (identity !== null && record.cmd === identity);
  };
}

/**
 * Read every record. Problems have a severity: 'error' for records that are
 * not valid or were edited, 'warning' for chain breaks (merges, removals).
 */
function readAll(root, { inspect = false } = {}) {
  if (inspect) {
    try {
      const { records, problems } = readBoundedLedger(root, {});
      return { records, problems };
    } catch (error) {
      const message = error.message === CORRECTION_LEDGER_LIMIT ?
        'Ledger exceeds 16 MiB. Archive completed history intact and reverify active work.' : 'unreadable or unsafe ledger';
      return { records: [], problems: [{ line: 1, severity: 'error', message }] };
    }
  }
  const file = projectFiles(root).evidence;
  return parseLedger(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
}

function parseLedger(contents, { ignoredCorrections } = {}) {
  const records = [];
  const problems = [];
  const invalid = (line, message) => {
    if (ignoredCorrections) throw new Error(`evidence ledger is damaged at line ${line}: ${message}`);
    problems.push({ line, severity: 'error', message });
  };
  const roundIds = new Set();
  const byId = new Map();
  const byWork = new Map();
  let prev = null;
  contents.split('\n').forEach((line, index) => {
    if (line.trim() === '') return;
    let record;
    try {
      record = JSON.parse(line);
    } catch (_) {
      invalid(index + 1, 'not valid JSON');
      return;
    }
    if (!record || typeof record !== 'object' || !KINDS.includes(record.kind) || !record.id || !record.time) {
      invalid(index + 1, 'record is missing kind, id, or time');
      return;
    }
    if (record.round !== undefined || record.roundBuilders !== undefined) {
      const problem = hasDuplicateKeys(line) ? 'duplicate keys in round record' :
        storedRoundProblem(record) || storedRoundLinksProblem(record.round, record.roundBuilders, byId, byWork);
      const key = !problem && council.roundIdKey(record.round.workId, record.round.id);
      if (problem || roundIds.has(key)) {
        invalid(index + 1, problem || 'duplicate round ID');
        return;
      }
      roundIds.add(key);
    }
    if (record.digest !== digestOf(record)) {
      invalid(index + 1, 'digest does not match the record (edited by hand?)');
    } else if ((record.prev || null) !== prev) {
      problems.push({ line: index + 1, severity: 'warning', message: 'chain break (usually a merge of two branches, or a removed record)' });
    }
    if (ignoredCorrections && record.corrections !== undefined && !validStoredCorrections(record)) {
      ignoredCorrections.add(record);
      problems.push({ line: index + 1, severity: 'warning', message: 'ignored unsafe or invalid review corrections' });
    }
    prev = record.digest || null;
    indexEvidence(byId, record, records.length);
    if (record.round) byWork.set(council.roundKey(record.round), record.round);
    records.push(record);
  });
  return { records, problems };
}

const MAX_CORRECTION_LEDGER_BYTES = 16 * 1024 * 1024;
const CORRECTION_LEDGER_LIMIT = 'evidence ledger exceeds the 16 MiB limit for review corrections';

/** Read a bounded snapshot from the same regular file whose size was checked. */
function readCorrectionLedger(root, { includeContents = false } = {}) {
  return readBoundedLedger(root, { includeContents, ignoredCorrections: new Set() });
}

function readBoundedLedger(root, { includeContents, ignoredCorrections }) {
  const file = projectFiles(root).evidence;
  const { inspectPath } = require('./project-memory');
  const initial = inspectPath(root, '.godpowers/evidence.jsonl');
  if (!['file', 'missing'].includes(initial.state)) throw new Error('evidence ledger must be a regular file inside the project');
  let fd;
  try {
    const { O_RDONLY, O_NONBLOCK, O_NOFOLLOW } = fs.constants;
    fd = fs.openSync(file, O_RDONLY | O_NONBLOCK | O_NOFOLLOW);
  } catch (error) {
    if (error.code === 'ENOENT') return { records: [], problems: [], ignoredCorrections, bytes: 0, ...(includeContents ? { contents: Buffer.alloc(0) } : {}) };
    throw error;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || initial.stat?.dev !== stat.dev || initial.stat?.ino !== stat.ino) {
      throw new Error('evidence ledger changed before the read');
    }
    if (stat.size > MAX_CORRECTION_LEDGER_BYTES) throw new Error(CORRECTION_LEDGER_LIMIT);
    // The extra byte detects growth since fstat without an unbounded read.
    const buffer = Buffer.alloc(stat.size + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const count = fs.readSync(fd, buffer, bytes, buffer.length - bytes, bytes);
      if (count === 0) break;
      bytes += count;
    }
    const after = fs.fstatSync(fd);
    if (bytes !== stat.size || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs) throw new Error('evidence ledger changed during the corrections read. Retry the command.');
    const ledger = parseLedger(buffer.toString('utf8', 0, bytes), { ignoredCorrections });
    return {
      ...ledger, ignoredCorrections, bytes, needsNewline: bytes > 0 && buffer[bytes - 1] !== 10,
      ...(includeContents ? { contents: buffer.subarray(0, bytes), stat } : {})
    };
  } finally {
    fs.closeSync(fd);
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withLock(file, fn) {
  const lock = `${file}.lock`;
  let fd;
  const leaseMs = 30000;
  let expires;
  const deadline = Date.now() + leaseMs;
  for (;;) {
    try {
      expires = Date.now() + leaseMs;
      fd = fs.openSync(lock, 'wx');
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
      if (stat && Date.now() - stat.mtimeMs > leaseMs) fs.rmSync(lock, { force: true });
      else if (Date.now() > deadline) throw new Error(`evidence ledger is locked: ${lock}`);
      else sleep(50);
    }
  }
  try {
    const acquired = fs.fstatSync(fd);
    const held = () => {
      const current = fs.lstatSync(lock, { throwIfNoEntry: false });
      return current?.isFile() && current.dev === acquired.dev && current.ino === acquired.ino &&
        current.birthtimeMs === acquired.birthtimeMs && current.ctimeMs === acquired.ctimeMs && Date.now() < expires;
    };
    try {
      return fn(() => {
        if (!held()) throw new Error('evidence ledger lock expired or replaced');
        if (Date.now() + 1000 >= expires) throw new Error('evidence ledger lock near expiry');
      });
    } finally {
      if (held()) fs.rmSync(lock, { force: true });
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Append one record. With `localCommand` (the exact command a verify ran) and
 * a usable local key, the record is signed with `local`. With
 * `requireCurrentTree`, compare before the ledger lock. Any later worktree
 * change leaves the record bound to the original tree.
 */
function append(root, fields, { localCommand, requireCurrentTree, covers, roundBase } = {}) {
  const file = projectFiles(root).evidence;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (requireCurrentTree) {
    const current = gitTools.treeFingerprint(root);
    if (current === null) throw new Error(NO_TREE);
    if (current !== fields.tree) throw new Error('worktree changed since the supplied fingerprint was captured. Review or audit the current worktree again before recording a pass.');
  }
  return withLock(file, checkLock => {
    const ledger = fields.round ? readCorrectionLedger(root, { includeContents: true }) :
      fields.corrections === undefined ? readAll(root) : readCorrectionLedger(root);
    const { records, bytes, needsNewline } = ledger;
    if (fields.round) fields = { ...fields, roundBuilders: validateSubmission(root, fields, roundBase, ledger) };
    if (fields.round && fields.kind === 'harden' && fields.verdict === 'fail') {
      fields.summary = 'Audit failed. Details withheld.';
      fields.round = JSON.parse(JSON.stringify(fields.round, (key, value) => {
        if (['location', 'evidence', 'consequence'].includes(key)) return '-';
        if (key === 'scope') return ['-'];
        return key === 'gaps' || key === 'tests' ? [] : value;
      }));
    }
    const last = records[records.length - 1];
    const retained = covers && currentCovers(root, covers);
    const record = {
      v: 1,
      fp: FP_VERSION,
      id: `ev_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      time: new Date().toISOString(),
      ...fields,
      ...(retained?.length ? { covers: retained } : {}),
      prev: last ? last.digest || null : null
    };
    const key = localCommand === undefined ? null : localKey({ create: true });
    if (key) record.local = localTag(key, record, localCommand);
    record.digest = digestOf(record);
    let json = JSON.stringify(record);
    if (record.round?.mode === 'council' || record.round?.mode === 'deep') {
      // Escape dashes in the ledger text while preserving the digested values.
      json = json.replace(/\u2013/g, '\\u2013').replace(/\u2014/g, '\\u2014');
    }
    const line = `${needsNewline ? '\n' : ''}${json}\n`;
    if (bytes !== undefined && bytes + Buffer.byteLength(line) > MAX_CORRECTION_LEDGER_BYTES) throw new Error(CORRECTION_LEDGER_LIMIT);
    if (fields.round) replaceLedger(file, ledger, line, checkLock);
    else {
      checkLock();
      fs.appendFileSync(file, line);
    }
    return record;
  });
}

function replaceLedger(file, ledger, line, checkLock) {
  // Even a hard exit must not leave a stageable second ledger.
  const dir = fs.mkdtempSync(file + '.');
  const ignore = path.join(dir, '.gitignore');
  const temporary = path.join(dir, 'ledger');
  let failure;
  let recorded = false;
  try {
    fs.writeFileSync(ignore, '*\n', { flag: 'wx' });
    const fd = fs.openSync(temporary, 'wx', ledger.stat.mode & 0o777);
    try {
      fs.writeFileSync(fd, ledger.contents);
      fs.writeFileSync(fd, line);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    checkLock();
    const current = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!current || ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].some(k => current[k] !== ledger.stat[k])) {
      throw new Error('evidence ledger changed during publication. Retry.');
    }
    checkLock();
    fs.renameSync(temporary, file);
    recorded = true;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      fs.rmSync(temporary, { force: true });
      fs.rmSync(ignore, { force: true });
      fs.rmdirSync(dir);
    } catch (error) {
      const outcome = recorded ? 'Round recorded.' : (failure?.message || 'Round was not recorded.');
      throw new AggregateError(failure ? [failure, error] : [error],
        outcome + ' Temporary ledger cleanup failed. Inspect the handoff.');
    }
  }
}

function keepTail(buffer, chunk) {
  const next = buffer + chunk;
  return next.length > TAIL_CHARS * 2 ? next.slice(-TAIL_CHARS * 2) : next;
}

/** Redact first, then cut, then drop a leading partial line. */
function finalTail(output) {
  const redacted = redact(output);
  if (redacted.length <= TAIL_CHARS) return redacted;
  const cut = redacted.slice(-TAIL_CHARS);
  const newline = cut.indexOf('\n');
  return newline === -1 ? cut : cut.slice(newline + 1);
}

/** The test name on a TAP or Node spec failure line, or null. Todo lines lack a final duration. */
function failedTestName(line) {
  // U+FEFF is a space here, so a color code still ends a word.
  const text = line.replace(/\u001b\[[0-9;]*m/g, '\ufeff').trim();
  const spec = /^\u2716\s(.*)\s\([\d.]+ms\)$/.exec(text);
  if (spec) return spec[1];
  const tap = /^not ok(?=\s|$)(?: \d+)?(?: -)?(.*)$/.exec(text);
  if (!tap || /\s#\s*(?:todo|skip)/i.test(tap[1])) return null;
  return tap[1].split(/\s#/, 1)[0].replace(/\\([\\#])/g, '$1');
}

/** Match the project root, as given and resolved, where a path starts. */
function rootPattern(cwd) {
  const roots = [cwd];
  try {
    roots.push(fs.realpathSync(cwd));
  } catch (_) { /* Use cwd. */ }
  const escaped = roots.map(root => (root + path.sep).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
  return new RegExp(`(^|[\\s"'\`(])(?:${escaped.join('|')})`, 'g');
}

/** Collect failing test names, bounded, as output streams. */
function failedTestCollector(cwd, mask = redact) {
  const root = rootPattern(cwd);
  const names = new Set();
  let tried = 0;
  let more = false;
  const take = (raw, cut) => {
    if (!raw) return;
    // A cut line can end in part of a secret.
    if (cut || ++tried > MAX_FAILURE_LINES) {
      more = true;
      return;
    }
    // Hidden characters can split a secret.
    const clean = mask(raw).replace(/\t/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, '');
    const name = mask(clean).replace(root, '$1').trim().slice(0, MAX_FAILED_TEST_CHARS);
    if (!name || names.has(name)) return;
    if (names.size < MAX_FAILED_TESTS) names.add(name);
    else more = true;
  };
  const stream = () => {
    let pending = '';
    let afterResult = false;
    let indent = null;
    // A TAP YAML block can quote other results.
    const end = () => {
      const cut = pending.length > MAX_LINE_CHARS;
      const line = pending.trimEnd();
      pending = '';
      if (indent && (!line || line.startsWith(indent))) {
        if (line === `${indent}...`) indent = null;
      } else if (afterResult && /^\s+---$/.test(line)) {
        indent = line.slice(0, -3);
      } else {
        indent = null;
        afterResult = /^\s*(?:not )?ok(?:\s|$)/.test(line);
        take(failedTestName(line), cut);
      }
    };
    const write = chunk => chunk.split('\n').forEach((part, index) => {
      if (index) end();
      pending += part.slice(0, MAX_LINE_CHARS + 1 - pending.length);
    });
    return { write, end };
  };
  return { stream, result: () => (names.size ? { failedTests: [...names], moreFailedTests: more || undefined } : {}) };
}

function normalizeTimeout(value) {
  if (value === undefined || value === null) return DEFAULT_TIMEOUT_SECONDS;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_TIMEOUT_SECONDS) {
    throw new Error(`--timeout must be a number of seconds between 1 and ${MAX_TIMEOUT_SECONDS}`);
  }
  return seconds;
}

function killTree(child, signal) {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else process.kill(-child.pid, signal);
  } catch (_) {
    // The process group already exited.
  }
}

/**
 * Run a shell command, keeping the output tail and failing test names. It runs in its
 * own process group; a timeout or a signal to this process ends the group.
 * With `args` (POSIX only) the command is a script for `/bin/sh -c` and `args`
 * are its positional parameters (`"$@"`), passed to the process as an argument
 * list, so they are never part of the shell's source text.
 */
function runCommand(command, { cwd, timeoutSeconds, args } = {}) {
  const seconds = normalizeTimeout(timeoutSeconds);
  return new Promise(resolve => {
    const started = Date.now();
    let output = '';
    let timedOut = false;
    let done = false;
    const failures = failedTestCollector(cwd);
    const options = {
      cwd,
      detached: process.platform !== 'win32',
      env: { ...process.env, GODPOWERS_VERIFY: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    };
    const child = args === undefined
      ? spawn(command, { ...options, shell: true })
      : spawn('/bin/sh', ['-c', command, 'godpowers-fast', ...args], options);
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const onSignal = signal => {
      killTree(child, 'SIGTERM');
      process.exit(signal === 'SIGINT' ? 130 : 143);
    };
    for (const signal of signals) process.on(signal, onSignal);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child, 'SIGTERM');
      setTimeout(() => killTree(child, 'SIGKILL'), 5000).unref();
    }, seconds * 1000);
    const scanners = [child.stdout, child.stderr].map(stream => {
      const scanner = failures.stream();
      stream.setEncoding('utf8');
      stream.on('data', chunk => {
        output = keepTail(output, chunk);
        scanner.write(chunk);
      });
      return scanner;
    });
    const finish = (code, error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const signal of signals) process.removeListener(signal, onSignal);
      let exit = typeof code === 'number' ? code : -1;
      if (timedOut) {
        exit = -1;
        output += `\n(timed out after ${seconds} seconds)`;
      }
      if (error) output += `\n(${error.message})`;
      child.stdout.destroy();
      child.stderr.destroy();
      for (const scanner of scanners) scanner.end();
      resolve({ exit, ok: exit === 0 && !timedOut, timedOut, ms: Date.now() - started, tail: finalTail(output), failures: failures.result() });
    };
    child.on('error', error => finish(-1, error));
    child.on('close', code => finish(code));
    // A background process started by the command can hold the output pipes
    // open after the command itself exits; stop waiting shortly after exit.
    child.on('exit', code => setTimeout(() => finish(code), EXIT_GRACE_MS).unref());
  });
}

/**
 * Execute `command` in the project and record the result. The record is bound
 * to the code as it was when the check started; if files changed while it ran
 * (a formatter, or another agent), `changedDuringRun` is set and the check
 * must run again to cover the new state.
 */
async function verify(root, command, { claim, timeoutSeconds, tree, covers } = {}) {
  if (!command || !String(command).trim()) throw new Error('verify needs a command, for example: godpowers verify "npm test"');
  normalizeTimeout(timeoutSeconds);
  validateCovers(root, covers);
  const treeBefore = tree !== undefined ? tree : gitTools.treeFingerprint(root);
  const exact = String(command);
  const run = await runCommand(command, { cwd: root, timeoutSeconds });
  const treeAfter = gitTools.treeFingerprint(root);
  const record = append(root, {
    kind: 'verify',
    tree: treeBefore,
    ...(treeBefore !== treeAfter ? { treeAfter, changedDuringRun: true } : {}),
    command: redact(command),
    cmd: commandIdentity(exact, { key: redact(exact) === exact ? null : localKey({ create: true }) }),
    claim: claim ? redact(claim).slice(0, 500) : null,
    exit: run.exit,
    ok: run.ok,
    timedOut: run.timedOut,
    ms: run.ms,
    ...(run.ok ? {} : run.failures),
    tail: run.tail
  }, { localCommand: command, covers });
  return { record, run };
}

function waive(root, reason) {
  if (!reason || !String(reason).trim()) throw new Error('waive needs a reason');
  return append(root, { kind: 'waive', tree: gitTools.treeFingerprint(root), reason: redact(reason).slice(0, 500) });
}

const MAX_DISMISSED = 20;
const MAX_DISMISSED_CHARS = 300;

function cleanDismissed(list) {
  return (Array.isArray(list) ? list : [list])
    .map(item => redact(item === true ? '' : item).trim().slice(0, MAX_DISMISSED_CHARS))
    .filter(Boolean)
    .slice(0, MAX_DISMISSED);
}

// Older passes only supported a free-form reviewer label.
const ROLE_VERSION = 1;
const MAX_IDENTITY_CHARS = 100;
const MAX_BUILDERS = 16;
const AGENT_IDENTITY = /^([a-z][a-z0-9.-]{0,31})\/([a-z0-9][a-z0-9._-]*)\/(low|medium|high|xhigh)$/i;
const PROVIDER_ALIASES = new Map([
  ['codex', 'openai'], ['openaicodex', 'openai'], ['chatgpt', 'openai'],
  ['claude', 'anthropic'], ['claudecode', 'anthropic'],
  ['antigravity', 'google'], ['gemini', 'google'], ['googleai', 'google'],
  ['googledeepmind', 'google'], ['deepmind', 'google'],
  ['grok', 'xai'],
  ['glm', 'zai'], ['zhipu', 'zai'], ['zhipuai', 'zai'], ['zaicodingplan', 'zai']
]);
const OPAQUE_PROVIDERS = new Set([
  'auto', 'cursor', 'grokbuild', 'opencode', 'openrouter', 't3', 't3code',
  'bedrock', 'awsbedrock', 'amazonbedrock', 'vertex', 'vertexai', 'googlevertex',
  'googlevertexanthropic', 'azure', 'azureopenai', 'azureai', 'githubcopilot'
]);
const UNREPORTED_IDENTITY = /^(?:unknown|unspecified|unreported|none|n[._-]?a|other|mixed|multiple|default|auto|tbd|placeholder|provider|model|unset|custom)(?:[._-]|$)/i;

function reportedIdentity(value) {
  if (typeof value !== 'string' || value.length > MAX_IDENTITY_CHARS) return null;
  const match = AGENT_IDENTITY.exec(value);
  if (!match || match[0] !== value || redact(value) !== value) return null;
  const [, name, model, effort] = match;
  const providerId = name.toLowerCase().replace(/[.-]/g, '');
  if (UNREPORTED_IDENTITY.test(name) || UNREPORTED_IDENTITY.test(model) || OPAQUE_PROVIDERS.has(providerId)) return null;
  return { provider: PROVIDER_ALIASES.get(providerId) || providerId, model: model.toLowerCase().replace(/[._-]/g, ''), effort: effort.toLowerCase() };
}

function identityFormat(flag) {
  return `--${flag} must be provider/model/effort (at most ${MAX_IDENTITY_CHARS} characters, with effort low, medium, high, or xhigh)`;
}

// Separation of reviewer and builder sessions is checked by the host; they may share a provider and model.
function builderProblem(builders) {
  if (!Array.isArray(builders) || builders.length === 0 || builders.length > MAX_BUILDERS) {
    return `supply at least one and at most ${MAX_BUILDERS} --builder values`;
  }
  const seen = new Set();
  for (const value of builders) {
    const builder = reportedIdentity(value);
    if (!builder) return identityFormat('builder');
    const key = `${builder.provider}/${builder.model}/${builder.effort}`;
    if (seen.has(key)) return 'duplicate --builder identity';
    seen.add(key);
  }
  return null;
}

/** Printable builder declarations, or an empty list when missing or invalid. */
function buildersOf(record) {
  return record && !builderProblem(record.builders) ? record.builders : [];
}

function passIdentityProblem(kind, reviewer, builders) {
  if (reviewer === undefined) return `record ${kind} --pass requires --reviewer provider/model/effort from the review or audit`;
  const who = reportedIdentity(reviewer);
  if (!who) return identityFormat('reviewer');
  if (kind === 'harden') return builders === undefined ? null : '--builder only applies to record review';
  if (builders === undefined) return 'record review --pass requires --builder provider/model/effort for every builder';
  return builderProblem(builders);
}

function hasPassIdentity({ kind, roleVersion, reviewer, builders }) {
  return roleVersion === ROLE_VERSION && !passIdentityProblem(kind, reviewer, builders);
}

const MAX_CORRECTIONS = 20;
const MAX_CORRECTION_INPUT = 1000;
const MAX_SCOPE_CHARS = 100;
const MAX_OBSERVATION_CHARS = 300;
const CORRECTION_FORMAT = '--correction needs "scope: observation"';
const UNSAFE_CORRECTION_TEXT = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

function cleanCorrections(list) {
  const items = Array.isArray(list) ? list : [list];
  if (items.length === 0 || items.length > MAX_CORRECTIONS) throw new Error(`supply between 1 and ${MAX_CORRECTIONS} corrections per review`);
  return items.map(item => {
    if (typeof item !== 'string') throw new Error(CORRECTION_FORMAT);
    if (item.length > MAX_CORRECTION_INPUT) throw new Error('--correction value is too long');
    if (UNSAFE_CORRECTION_TEXT.test(item)) throw new Error('--correction must be a single line of printable text');
    const colon = item.indexOf(':');
    const scope = item.slice(0, colon).trim();
    const observation = item.slice(colon + 1).trim();
    if (colon < 0 || !scope || !observation) throw new Error(CORRECTION_FORMAT);
    if (scope.length > MAX_SCOPE_CHARS) throw new Error(`--correction scope is limited to ${MAX_SCOPE_CHARS} characters`);
    if (observation.length > MAX_OBSERVATION_CHARS) throw new Error(`--correction observation is limited to ${MAX_OBSERVATION_CHARS} characters`);
    const text = `${scope}: ${observation}`;
    if (redact(text) !== text) throw new Error('--correction resembles a credential. Remove any secrets and use a neutral scope like "auth" if the scope resembles a credential name.');
    return { scope, observation };
  });
}

function validStoredCorrections(record) {
  const { corrections, kind, id, verdict } = record;
  if (kind !== 'review' || !['pass', 'fail'].includes(verdict) || typeof id !== 'string' || !/^ev_[a-z0-9]+_[0-9a-f]{6}$/.test(id)) return false;
  if (!Array.isArray(corrections) || corrections.length === 0 || corrections.length > MAX_CORRECTIONS) return false;
  return corrections.every(note => {
    if (!note || typeof note !== 'object' || Object.keys(note).length !== 2) return false;
    const { scope, observation } = note;
    if (typeof scope !== 'string' || typeof observation !== 'string') return false;
    const text = `${scope}: ${observation}`;
    return scope && scope.length <= MAX_SCOPE_CHARS && scope === scope.trim() && !scope.includes(':') &&
      observation && observation.length <= MAX_OBSERVATION_CHARS && observation === observation.trim() &&
      !UNSAFE_CORRECTION_TEXT.test(text) && redact(text) === text;
  });
}

function roundIdentityProblem(reviewer, builders) {
  const identity = reportedIdentity(reviewer);
  return !identity || builderProblem(builders);
}

function checkRoundReport(round, builders) {
  return council.reportProblem(round, { builders, identityProblem: roundIdentityProblem, redact });
}

function designatedIdentity(round) {
  return round.assessments.find(entry => entry.perspective === round.designated).identity;
}

function storedRoundProblem(record) {
  const { round, roundBuilders } = record;
  const problem = checkRoundReport(round, roundBuilders);
  if (problem) return problem;
  if (record.fp !== FP_VERSION || record.kind !== round.stage || record.tree !== round.tree ||
      record.verdict !== round.verdict || record.reviewer !== designatedIdentity(round) ||
      (record.kind === 'review' && (builderProblem(record.builders) || !council.sameList(record.builders, roundBuilders))) ||
      (record.verdict === 'pass' && !hasPassIdentity(record))) return 'round conflicts with its attestation';
  return null;
}

function indexEvidence(byId, record, position) {
  byId.set(record.id, byId.has(record.id) ? null : { record, position });
}

function storedRoundLinksProblem(round, builders, byId, byWork) {
  const checked = byId.get(round.checkId);
  const check = checked?.record;
  if (check?.kind !== 'verify' || check.fp !== FP_VERSION || check.tree !== round.tree || check.exit !== 0 ||
      check.ok !== true || check.changedDuringRun || check.timedOut) return 'round check reference is invalid or out of order';
  if (round.reviewId !== undefined) {
    const reviewed = byId.get(round.reviewId);
    const review = reviewed?.record;
    if (review?.kind !== 'review' || review.fp !== FP_VERSION || review.tree !== round.tree || review.verdict !== 'pass' ||
        !hasPassIdentity(review) || (review.round?.base ?? review.diff?.base) !== round.base ||
        reviewed.position <= checked.position || !builders.every(builder => review.builders.includes(builder)) ||
        (review.round && review.round.checkId !== round.checkId)) return 'round review reference is invalid or out of order';
  }
  if (council.missingDisposition(round, byWork.get(council.roundKey(round)))) return 'an earlier finding has no disposition for this round';
  return null;
}

function validateSubmission(root, fields, base, ledger) {
  const { round } = fields;
  const state = require('./state').read(root);
  const builders = state?.handoff?.value?.builders;
  if (!builders) throw new Error('record --round-stdin requires a valid Handoff section');
  const problem = checkRoundReport(round, builders);
  if (problem) throw new Error(problem);
  if (round.base !== base?.sha || round.base !== base?.ref) throw new Error('record --round-stdin requires --base with the resolved round commit');
  if (fields.kind !== round.stage || fields.tree !== round.tree || fields.verdict !== round.verdict ||
      fields.reviewer !== designatedIdentity(round) ||
      (fields.kind === 'review' && (!fields.builders || !council.sameList(fields.builders, builders)))) {
    throw new Error('round conflicts with the fingerprint, verdict, reviewer, or builder declarations');
  }
  const riskTools = require('./risk');
  const required = riskTools.requirements(riskTools.classify(root, { base }).tier);
  const tree = gitTools.treeFingerprint(root);
  const status = statusFor(ledger.records, tree, { command: require('./gate').declaredCheck(state) });
  const context = { state, base, tree, status, required, ...ledger };
  const mismatch = council.submissionProblem(round, context, council.completion(context));
  if (mismatch) throw new Error(mismatch);
  const byId = new Map();
  const byWork = new Map();
  ledger.records.forEach((record, position) => {
    indexEvidence(byId, record, position);
    if (record.round) byWork.set(council.roundKey(record.round), record.round);
  });
  const linkProblem = storedRoundLinksProblem(round, builders, byId, byWork);
  if (linkProblem) throw new Error(linkProblem);
  return builders;
}

function reviewDiff(root, base) {
  const stat = base && base.sha ? gitTools.diffStat(root, base.sha) : null;
  return stat ? { base: base.sha, ...stat } : null;
}

/**
 * Record an outcome for the current code. Passing reviews and audits bind
 * the reported identities to the tree captured before the run. A failure
 * can still carry an optional free-form reviewer label.
 */
function attest(root, kind, { pass, summary, dismissed, corrections, reviewer, builders, base, expectTree, covers, round }) {
  if (!ATTEST_KINDS.includes(kind)) throw new Error(`record kind must be one of: ${ATTEST_KINDS.join(', ')}`);
  if (typeof pass !== 'boolean') throw new Error('record needs --pass or --fail');
  if (!summary || !String(summary).trim()) throw new Error('record needs --summary "<one line>"');
  if (dismissed !== undefined && kind !== 'review') throw new Error('--dismiss only applies to record review');
  if (corrections !== undefined && kind !== 'review') throw new Error('--correction only applies to record review');
  if (reviewer !== undefined && kind !== 'review' && kind !== 'harden') throw new Error('--reviewer only applies to record review or harden');
  if (builders !== undefined && kind !== 'review') throw new Error('--builder only applies to record review');
  if (covers !== undefined && (kind !== 'review' || !pass)) throw new Error('--covers only applies to record review --pass');
  validateCovers(root, covers);
  if (round !== undefined && (!['review', 'harden'].includes(kind) || !round || typeof round !== 'object' ||
      typeof round.tree !== 'string' || !TREE_PATTERN.test(round.tree))) throw new Error('invalid round fingerprint or stage');
  const passingInspection = pass && kind !== 'ship';
  if (passingInspection) {
    if (expectTree === undefined) throw new Error(`record ${kind} --pass requires --expect-tree with the fingerprint captured before the review or audit. ${RERUN_REVIEW}`);
    if (typeof expectTree !== 'string' || !TREE_PATTERN.test(expectTree)) {
      throw new Error(`--expect-tree must be a worktree fingerprint (64 lowercase hex characters). ${RERUN_REVIEW}`);
    }
    if (!gitTools.isRepo(root)) throw new Error(NO_TREE);
  } else if (expectTree !== undefined) {
    throw new Error('--expect-tree only applies to record review --pass or record harden --pass');
  }
  const identityProblem = passingInspection
    ? passIdentityProblem(kind, reviewer, builders)
    : builders === undefined ? null : builderProblem(builders);
  if (identityProblem) throw new Error(identityProblem);
  const notes = dismissed === undefined ? [] : cleanDismissed(dismissed);
  const observations = corrections === undefined ? null : cleanCorrections(corrections);
  const who = passingInspection ? reviewer : reviewer === true ? '' : redact(reviewer).trim().slice(0, MAX_IDENTITY_CHARS);
  return append(root, {
    kind,
    tree: expectTree ?? round?.tree ?? gitTools.treeFingerprint(root),
    head: gitTools.headCommit(root),
    verdict: pass ? 'pass' : 'fail',
    summary: redact(summary).slice(0, 500),
    ...(passingInspection ? { roleVersion: ROLE_VERSION } : {}),
    ...(who ? { reviewer: who } : {}),
    ...(builders ? { builders } : {}),
    ...(kind === 'review' ? { diff: reviewDiff(root, base) } : {}),
    ...(round ? { round } : {}),
    ...(notes.length ? { dismissed: notes } : {}),
    ...(observations ? { corrections: observations } : {})
  }, { requireCurrentTree: expectTree !== undefined && !round, roundBase: base, covers });
}

/**
 * The latest verify record of `command` on `tree`, when it can stand in for a
 * new run. `ledger` is what `readAll` returns. Everything must hold: the
 * ledger has no integrity errors anywhere; the record is the latest for this
 * tree, fingerprint version, and command; it passed and was not cut short;
 * and its `local` signature verifies with this machine's key over the exact
 * command (the stored command is redacted, so two commands can share it), and
 * it has this command's `cmd` identity, the same test the gates apply (a signed
 * record without one, from an earlier build, is not reusable). Without a usable
 * key nothing is reusable.
 */
function findReusable(ledger, tree, command, { key = localKey() } = {}) {
  if (!ledger || !Array.isArray(ledger.records) || !tree || !command || !key) return null;
  if ((ledger.problems || []).some(problem => problem.severity === 'error')) return null;
  const wanted = redact(command);
  let latest = null;
  for (const record of ledger.records) {
    if (record.kind === 'verify' && record.tree === tree && (record.fp || 0) === FP_VERSION && record.command === wanted) latest = record;
  }
  if (!latest || !latest.ok || latest.changedDuringRun || latest.timedOut) return null;
  if (!commandMatcher(command, { key })(latest)) return null;
  return sameTag(latest.local, localTag(key, latest, command)) ? latest : null;
}

/**
 * Review rounds since the last pass with eligible identities. Older or invalid
 * passes stay in the ledger and are skipped here.
 */
function reviewHistory(records) {
  const reviews = records.filter(record => record.kind === 'review' && (record.verdict !== 'pass' || hasPassIdentity(record)));
  let lastIndex = -1;
  reviews.forEach((record, index) => { if (record.verdict === 'pass') lastIndex = index; });
  const rounds = reviews.slice(lastIndex + 1);
  return { lastPass: lastIndex === -1 ? null : reviews[lastIndex], rounds, failedSinceLastPass: rounds.length };
}

/**
 * Evidence status for one fingerprint:
 *   check:  'pass' | 'fail' | 'waived' | 'none'   (last counted verify or waive)
 *   review, harden, ship: 'pass' | 'fail' | 'none' (last attestation)
 * Every record counts only on the exact `tree`: any edit, documentation
 * included, voids it. Verify records count only through their `cmd` identity
 * (see `commandMatcher`): when `command` is given (the project's declared
 * check), only records of that exact command count, and records without the
 * identity never do; other checks are recorded but do not satisfy gates.
 * `key` is the machine-local key, read when not given. `last` holds the
 * attestation record each judgment came from. Passing reviews and audits
 * count only with the reported identities required of a new attestation.
 * A current audit failure requires an eligible pass on that tree to clear.
 */
function statusFor(records, tree, { command, key } = {}) {
  const result = { check: 'none', review: 'none', harden: 'none', ship: 'none', lastCheck: null, last: { review: null, harden: null, ship: null } };
  if (!tree) return result;
  const ranDeclared = commandMatcher(command, { key });
  for (const record of records) {
    if ((record.fp || 0) !== FP_VERSION || record.tree !== tree) continue;
    if (ATTEST_KINDS.includes(record.kind)) {
      const pass = record.verdict === 'pass';
      const invalidPass = pass && record.kind !== 'ship' && !hasPassIdentity(record);
      if (invalidPass && record.kind === 'harden' && result.harden === 'fail') continue;
      result[record.kind] = invalidPass ? 'none' : pass ? 'pass' : 'fail';
      result.last[record.kind] = invalidPass ? null : record;
    } else if (record.kind === 'verify') {
      if (!ranDeclared(record)) continue;
      result.check = record.ok ? 'pass' : 'fail';
      result.lastCheck = record;
    } else if (record.kind === 'waive') {
      result.check = 'waived';
      result.lastCheck = record;
    }
  }
  return result;
}

module.exports = {
  KINDS,
  ATTEST_KINDS,
  FP_VERSION,
  canonical,
  digestOf,
  redact,
  localKey,
  localTag,
  commandIdentity,
  commandMatcher,
  readAll,
  readCorrectionLedger,
  append,
  finalTail,
  normalizeTimeout,
  failedTestCollector,
  runCommand,
  verify,
  waive,
  attest,
  findReusable,
  reviewHistory,
  buildersOf,
  hasPassIdentity,
  builderProblem,
  statusFor
};
