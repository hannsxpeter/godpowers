/** Lightweight advisory observations kept apart from the Stop baseline. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');

const { projectFiles } = require('./paths');

const LABELS = ['branch', 'HEAD', 'target ref', 'state', 'plan', 'decisions'];
const GIT_SIGNAL_COUNT = 3;
const UNKNOWN_GIT = 'unknown';
const NOTE_BYTES = 64 * 1024;
const MARKER_BYTES = 1024;
const READ_FLAGS = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
const DIGEST = /^[0-9a-f]{64}$/;
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Read-only Git plumbing with a fixed environment and a short deadline. */
function localGit(root, args, maxBuffer = 8192) {
  return childProcess.spawnSync('git', [
    '--no-pager', '--no-replace-objects',
    '-c', 'core.fsmonitor=false',
    '-c', `core.hooksPath=${os.devNull}`,
    '-c', 'core.preloadIndex=false',
    ...args
  ], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: os.devNull,
      GIT_OPTIONAL_LOCKS: '0',
      GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: '',
      GIT_TERMINAL_PROMPT: '0'
    },
    maxBuffer,
    timeout: 250,
    killSignal: 'SIGKILL',
    windowsHide: true
  });
}

function refResult(root, args) {
  const result = localGit(root, args);
  if (!result.error && result.status === 0 && result.stdout.at(-1) === 10) {
    return result.stdout.subarray(0, -1);
  }
  if (!result.error && result.status === 1) return null;
  throw new Error('Git reference unavailable');
}

function refId(root, ref) {
  const id = refResult(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', ref]);
  if (id && !OBJECT_ID.test(id.toString('ascii'))) throw new Error('Invalid Git object ID');
  return id;
}

function gitSignals(root) {
  try {
    const branch = refResult(root, ['symbolic-ref', '--quiet', 'HEAD']);
    const head = refId(root, 'HEAD');
    const remoteRef = 'refs/remotes/origin/HEAD';
    const remote = refId(root, remoteRef);
    const main = remote ? null : refId(root, 'refs/heads/main');
    const target = remote
      ? Buffer.concat([refResult(root, ['symbolic-ref', '--quiet', remoteRef]) || Buffer.from(remoteRef), remote])
      : main;
    return [branch, head, target].map(value => value && hash(value));
  } catch (_) {
    // An unavailable repository or Git command leaves prior Git signals alone.
    return null;
  }
}

function readBounded(file, bytes, initial) {
  const fd = fs.openSync(file, READ_FLAGS);
  try {
    const stat = fs.fstatSync(fd, { bigint: true });
    if (!stat.isFile() || initial.dev !== stat.dev || initial.ino !== stat.ino) throw new Error('File changed during read');
    const buffer = Buffer.alloc(bytes);
    return buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, 0));
  } finally {
    fs.closeSync(fd);
  }
}

function noteSignal(file, stat) {
  if (!stat?.isFile()) return null;
  if (stat.size > BigInt(NOTE_BYTES)) {
    return hash(`${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`);
  }
  return hash(readBounded(file, NOTE_BYTES + 1, stat));
}

function hasNotesDirectory(files) {
  return fs.lstatSync(files.dir, { throwIfNoEntry: false })?.isDirectory();
}

function noteStat(file) {
  return fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
}

function privateDirectory(dir, uid, create) {
  if (create) {
    try {
      fs.mkdirSync(dir, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  return stat?.isDirectory() && stat.uid === uid && (stat.mode & 0o077) === 0;
}

function readMarker(file, uid) {
  const stat = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.uid !== BigInt(uid) || stat.nlink !== 1n || (stat.mode & 0o077n) !== 0n) {
    throw new Error('Unsafe turn marker');
  }
  if (stat.size > BigInt(MARKER_BYTES)) return null;
  try {
    const value = JSON.parse(readBounded(file, MARKER_BYTES + 1, stat));
    return Array.isArray(value) && value.length === LABELS.length
      && value.every((digest, index) => digest === null
        || (index < GIT_SIGNAL_COUNT && digest === UNKNOWN_GIT)
        || (typeof digest === 'string' && DIGEST.test(digest))) ? value : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function writeMarker(file, signals) {
  const scratch = `${file}.${crypto.randomBytes(8).toString('hex')}`;
  const fd = fs.openSync(scratch, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(signals));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(scratch, file);
  } finally {
    fs.rmSync(scratch, { force: true });
  }
}

function validSessionId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(id);
}

/**
 * Seed on startup, compare on prompts. Concurrent callbacks skip a busy marker.
 * The OS temp area owns retention. No global marker scan runs from a hook.
 */
function observe(root, id, seedOnly = false) {
  if (!validSessionId(id) || typeof process.getuid !== 'function') return [];
  try {
    const uid = process.getuid();
    const tmp = fs.realpathSync(os.tmpdir());
    const tmpStat = fs.statSync(tmp);
    if (![0, uid].includes(tmpStat.uid) || ((tmpStat.mode & 0o022) && !(tmpStat.mode & 0o1000))) return [];
    const canonicalRoot = fs.realpathSync(root);
    const files = projectFiles(canonicalRoot);
    const canSeed = hasNotesDirectory(files) && noteStat(files.state)?.isFile();
    const dir = path.join(tmp, `godpowers-turns-${uid}`);
    if (!privateDirectory(dir, uid, canSeed)) return [];
    const file = path.join(dir, `${hash(`${canonicalRoot}\0${id}`)}.json`);
    if (!canSeed && !fs.existsSync(file)) return [];
    const lock = `${file}.lock`;
    fs.mkdirSync(lock, { mode: 0o700 });
    try {
      const previous = readMarker(file, uid);
      if (previous && seedOnly) return [];
      const notesDir = hasNotesDirectory(files);
      const state = notesDir ? noteStat(files.state) : null;
      if (!previous && !state?.isFile()) return [];
      const git = gitSignals(canonicalRoot)
        ?? previous?.slice(0, GIT_SIGNAL_COUNT)
        ?? Array(GIT_SIGNAL_COUNT).fill(UNKNOWN_GIT);
      const signals = [
        ...git,
        noteSignal(files.state, state),
        notesDir ? noteSignal(files.plan, noteStat(files.plan)) : null,
        notesDir ? noteSignal(files.decisions, noteStat(files.decisions)) : null
      ];
      if (previous && signals.every((value, index) => value === previous[index])) return [];
      writeMarker(file, signals);
      return previous ? LABELS.filter((_, index) =>
        previous[index] !== UNKNOWN_GIT && signals[index] !== previous[index]) : [];
    } finally {
      fs.rmdirSync(lock);
    }
  } catch (_) {
    return [];
  }
}

module.exports = { localGit, observe, validSessionId };
