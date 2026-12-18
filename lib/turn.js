/** Lightweight advisory observations kept apart from the Stop baseline. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { isDeepStrictEqual } = require('node:util');

const { projectFiles } = require('./paths');
const { NO_FSMONITOR } = require('./git');
const { tempRoot, requireOutsideProject, privateDirectory, privateDirectoryStat, privateFile } = require('./private-temp');
const stateStore = require('./state');

const LABELS = ['branch', 'HEAD', 'target ref', 'state', 'plan', 'decisions'];
const STATE_FIELDS = {
  goal: state => state.goal,
  now: state => state.now,
  next: state => state.next,
  verify: state => state.data.verify,
  risks: state => state.sections.Risks?.lines.map(entry => entry.text).join('\n').trim(),
  stage: state => state.data.stage,
  gate: state => state.data.gate,
  settings: state => [state.data.fast, state.data.docs, state.data.risk],
  outcome: state => [state.data.outcome, state.data.reason]
};
const STATE_LABELS = Object.keys(STATE_FIELDS);
const CHANGE_LABELS = [...LABELS, ...STATE_LABELS, 'open critical risks'];
const GIT_SIGNAL_COUNT = 3;
const UNKNOWN_GIT = 'unknown';
const NOTE_BYTES = 64 * 1024;
const MARKER_BYTES = 2048;
const READ_FLAGS = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
const FIFO_WRITE_FLAGS = fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;
const DIGEST = /^[0-9a-f]{64}$/;
const LOCK_OWNER = /^([1-9][0-9]{0,9})-[0-9a-f]{16}$/;
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const UPDATED_LINE = /^updated:[ \t]+(["']?)\d{4}-\d{2}-\d{2}\1[ \t]*\n/m;

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Read-only Git plumbing with a fixed environment and a short deadline. */
function localGit(root, args, maxBuffer = 8192) {
  return childProcess.spawnSync('git', [
    '--no-pager', '--no-replace-objects',
    '-c', NO_FSMONITOR,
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

function stateSignal(file, stat) {
  if (!stat?.isFile() || stat.size > BigInt(NOTE_BYTES)) return noteSignal(file, stat);
  const bytes = readBounded(file, NOTE_BYTES + 1, stat);
  const digest = hash(bytes);
  if (bytes.length > NOTE_BYTES) return digest;
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).replace(/\r\n/g, '\n');
  } catch (_) {
    return digest;
  }
  const state = stateStore.parse(source);
  if (!state.hasFrontmatter || state.frontmatterDiagnostics.length || state.invalidRisks.length) return digest;
  const end = source.indexOf('\n---', 3) + 1;
  if (end + 3 < source.length && source[end + 3] !== '\n') return digest;
  const withoutUpdated = source.slice(0, end).replace(UPDATED_LINE, '') + source.slice(end);
  // A set change can signal an opening even when the count stays the same.
  const openCritical = stateStore.openRisks(state, 'critical').map(risk => risk.text).sort();
  return {
    digest,
    undated: hash(withoutUpdated),
    fields: STATE_LABELS.map(label => hash(JSON.stringify(STATE_FIELDS[label](state) ?? null))),
    critical: openCritical.length ? hash(JSON.stringify(openCritical)) : null
  };
}

function stateChanges(previous, current) {
  if ((previous?.digest ?? previous) === (current?.digest ?? current)) return [];
  if (!previous?.undated || !current?.undated) return ['state'];
  if (previous.undated === current.undated) return [];
  const changed = STATE_LABELS.filter((_, index) => previous.fields[index] !== current.fields[index]);
  if (!changed.length) return ['state'];
  const criticalChanged = current.critical !== null && previous.critical !== current.critical;
  return criticalChanged ? changed.map(label => label === 'risks' ? 'open critical risks' : label) : changed;
}

function hasNotesDirectory(files) {
  return fs.lstatSync(files.dir, { throwIfNoEntry: false })?.isDirectory();
}

function noteStat(file) {
  return fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
}

function isDigest(value) {
  return typeof value === 'string' && DIGEST.test(value);
}

function validStateSignal(value) {
  return value && typeof value === 'object' && Object.keys(value).length === 4
    && isDigest(value.digest) && isDigest(value.undated)
    && Array.isArray(value.fields) && value.fields.length === STATE_LABELS.length && value.fields.every(isDigest)
    && (value.critical === null || isDigest(value.critical));
}

function validSignals(value) {
  return Array.isArray(value) && value.length === LABELS.length
    && value.every((signal, index) => signal === null || isDigest(signal)
      || (index < GIT_SIGNAL_COUNT && signal === UNKNOWN_GIT)
      || (LABELS[index] === 'state' && validStateSignal(signal)));
}

function validGrokMarker(value) {
  return value && typeof value === 'object' && Object.keys(value).length === 3
    && validSignals(value.signals) && [true, 'tool', false].includes(value.brief)
    && Array.isArray(value.changed) && value.changed.length <= CHANGE_LABELS.length
    && value.changed.every(label => CHANGE_LABELS.includes(label))
    && new Set(value.changed).size === value.changed.length;
}

function readMarker(file, uid, grok) {
  const stat = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!stat) return null;
  if (!privateFile(stat, uid)) {
    throw new Error('Unsafe turn marker');
  }
  if (stat.size > BigInt(MARKER_BYTES)) return null;
  try {
    const bytes = readBounded(file, MARKER_BYTES + 1, stat);
    if (bytes.length > MARKER_BYTES) return null;
    const value = JSON.parse(bytes);
    return (grok ? validGrokMarker(value) : validSignals(value)) ? value : null;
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

function privateGrokFifo(stat, uid) {
  return stat?.isFIFO() && stat.nlink === 1n && stat.uid === BigInt(uid) && (stat.mode & 0o7777n) === 0o600n;
}

function sameGrokFifo(stat, initial, uid) {
  return privateGrokFifo(stat, uid) && stat.dev === initial.dev && stat.ino === initial.ino;
}

function canPublishGrokOwner(lock, uid) {
  const directory = fs.lstatSync(lock, { throwIfNoEntry: false });
  if (!directory) return true;
  if (!privateDirectoryStat(directory, uid)) throw new Error('Unsafe Grok lock directory');
  let dir;
  try {
    dir = fs.opendirSync(lock);
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
  let owner;
  try {
    owner = dir.readSync();
    if (!owner) return true;
    const pid = Number(LOCK_OWNER.exec(owner.name)?.[1]);
    if (!pid || pid > 0x7fffffff || dir.readSync()) throw new Error('Invalid Grok lock owner');
  } finally {
    dir.closeSync();
  }
  const token = path.join(lock, owner.name);
  const initial = noteStat(token);
  if (!initial) return true;
  if (!privateGrokFifo(initial, uid)) throw new Error('Unsafe Grok lock token');
  let writer;
  try {
    writer = fs.openSync(token, FIFO_WRITE_FLAGS);
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    if (error.code !== 'ENXIO') throw error;
    // A nonblocking FIFO writer gets ENXIO only when no reader is present.
    // The next owner always publishes a different, already open token.
    const current = noteStat(token);
    if (!current) return true;
    if (!sameGrokFifo(current, initial, uid)) throw new Error('Grok lock token changed during probe');
    fs.rmSync(token, { force: true });
    return true;
  }
  fs.closeSync(writer);
  return false;
}

function releaseGrokMarker(dir, owner, reader) {
  try {
    fs.rmSync(path.join(dir, owner), { force: true });
    fs.rmdirSync(dir);
  } catch (error) {
    if (!['ENOENT', 'EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
  } finally {
    if (reader !== undefined) fs.closeSync(reader);
  }
}

function makeGrokFifo(token) {
  const options = { cwd: '/', env: {}, timeout: 250, killSignal: 'SIGKILL', stdio: 'ignore' };
  const args = ['-m', '600', token];
  let result = childProcess.spawnSync('/usr/bin/mkfifo', args, options);
  if (result.error?.code === 'ENOENT') result = childProcess.spawnSync('/bin/mkfifo', args, options);
  if (result.error || result.status !== 0) throw new Error('Could not create Grok lock FIFO');
}

function publishGrokOwner(lock, owner, uid) {
  // Publishing a nonempty directory is atomic and cannot replace a live
  // owner's nonempty directory. Open the reader before publishing it so
  // any contender can distinguish a live owner from an abandoned FIFO.
  const scratch = fs.mkdtempSync(`${lock}.incoming-`);
  const token = path.join(scratch, owner);
  let reader;
  let published = false;
  try {
    makeGrokFifo(token);
    const initial = noteStat(token);
    if (!privateGrokFifo(initial, uid)) throw new Error('Unsafe incoming Grok lock token');
    reader = fs.openSync(token, READ_FLAGS);
    if (!sameGrokFifo(fs.fstatSync(reader, { bigint: true }), initial, uid)) {
      throw new Error('Incoming Grok lock token changed during open');
    }
    try {
      fs.renameSync(scratch, lock);
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      return;
    }
    published = true;
    return () => releaseGrokMarker(lock, owner, reader);
  } finally {
    if (!published) releaseGrokMarker(scratch, owner, reader);
  }
}

function acquireGrokMarker(lock, uid) {
  const owner = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (let retries = 80; retries >= 0; retries--) {
    if (canPublishGrokOwner(lock, uid)) {
      const release = publishGrokOwner(lock, owner, uid);
      if (release) return release;
    }
    if (retries) Atomics.wait(wait, 0, 0, 25);
  }
  throw new Error('Grok lock is busy');
}

// The OS temp area owns retention. No global marker scan runs from a hook.
function withMarker(root, id, { grok, take = false }, transact) {
  if (!validSessionId(id) || typeof process.getuid !== 'function') return;
  try {
    const uid = process.getuid();
    const tmp = tempRoot(uid);
    const canonicalRoot = fs.realpathSync(root);
    const files = projectFiles(canonicalRoot);
    const canSeed = !take && hasNotesDirectory(files) && noteStat(files.state)?.isFile();
    const dir = path.join(tmp, `godpowers-turns-${uid}`);
    if (grok) {
      requireOutsideProject(dir, canonicalRoot);
      requireOutsideProject(canonicalRoot, dir);
    }
    if (!privateDirectory(dir, uid, canSeed)) return;
    // Reseed Grok once after upgrading from PID-based locks. A legacy lock
    // with a live PID cannot distinguish its original owner from PID reuse.
    const key = hash(`${canonicalRoot}\0${id}${grok ? '\0grok-fifo' : ''}`);
    const file = path.join(dir, `${key}.json`);
    if (!grok && !canSeed && !fs.existsSync(file)) return;
    const lock = `${file}.lock`;
    const release = grok ? acquireGrokMarker(lock, uid) : null;
    if (!grok) fs.mkdirSync(lock, { mode: 0o700 });
    try {
      return transact(file, readMarker(file, uid, grok), canonicalRoot, files);
    } finally {
      if (release) release();
      else fs.rmdirSync(lock);
    }
  } catch (_) {
    // Advisory storage failures do not change any hook decision.
  }
}

/** Seed on startup and compare on prompts. */
function observe(root, id, seedOnly = false, grok = false) {
  return withMarker(root, id, { grok }, (file, marker, canonicalRoot, files) => {
    const previous = grok ? marker?.signals : marker;
    if (previous && seedOnly) return [];
    const notesDir = hasNotesDirectory(files);
    const state = notesDir ? noteStat(files.state) : null;
    if (!previous && !state?.isFile()) return [];
    const git = gitSignals(canonicalRoot)
      ?? previous?.slice(0, GIT_SIGNAL_COUNT)
      ?? Array(GIT_SIGNAL_COUNT).fill(UNKNOWN_GIT);
    const signals = [
      ...git,
      stateSignal(files.state, state),
      notesDir ? noteSignal(files.plan, noteStat(files.plan)) : null,
      notesDir ? noteSignal(files.decisions, noteStat(files.decisions)) : null
    ];
    if (isDeepStrictEqual(signals, previous)) return [];
    const changed = previous ? LABELS.flatMap((label, index) => {
      if (label === 'state') return stateChanges(previous[index], signals[index]);
      return previous[index] !== UNKNOWN_GIT && signals[index] !== previous[index] ? [label] : [];
    }) : [];
    writeMarker(file, grok ? {
      signals,
      brief: marker?.brief ?? true,
      changed: [...new Set([...(marker?.changed ?? []), ...changed])]
    } : signals);
    return changed;
  }) ?? [];
}

function takeGrokContext(root, id, delivery, render) {
  return withMarker(root, id, { grok: true, take: true }, (file, marker, canonicalRoot) => {
    if (!marker) return;
    const brief = marker.brief === true || (delivery === 'tool' && marker.brief === 'tool');
    if (!brief && !marker.changed.length) return;
    // Render at delivery time. If it fails, keep the prior pending marker.
    const output = render(canonicalRoot, { brief, changed: marker.changed });
    if (output) {
      // Stop delivers only the stage. Keep the full brief pending for a tool.
      const pending = delivery === 'stop' && marker.brief ? 'tool' : false;
      writeMarker(file, { signals: marker.signals, brief: pending, changed: [] });
    }
    return output;
  });
}

module.exports = { localGit, observe, takeGrokContext, validSessionId };
