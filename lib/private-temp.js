const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function nonRootPath(requested, message, canonical) {
  if (!path.isAbsolute(requested)) throw new Error(message);
  const dir = canonical ? fs.realpathSync.native(requested) : path.resolve(requested);
  if (dir === path.parse(dir).root) throw new Error(message);
  return dir;
}

function validateAncestry(dir, uid, message) {
  const root = path.parse(dir).root;
  if (uid === undefined && !/^[a-z]:\\$/i.test(root)) throw new Error(message);

  // In a sticky directory only root or the owner of the directory or entry
  // can replace that entry. Both owners are checked along the path.
  const ancestors = [];
  for (let parent = dir; parent !== root; parent = path.dirname(parent)) ancestors.push(parent);
  for (const parent of [root, ...ancestors.reverse()]) {
    const stat = fs.lstatSync(parent);
    if (!stat.isDirectory() || (uid !== undefined && ((stat.uid !== 0 && stat.uid !== uid)
        || ((stat.mode & 0o022) && !(stat.mode & 0o1000))))) {
      throw new Error(message);
    }
  }
}

function tempRoot(uid) {
  const message = 'Unsafe temporary directory';
  const dir = nonRootPath(os.tmpdir(), message, true);
  if (uid !== undefined) validateAncestry(dir, uid, message);
  return dir;
}

function homeRoot(uid) {
  const message = 'Unsafe session home directory';
  // The Windows account profile provides the inherited ACLs. USERPROFILE can
  // be overridden, so ask the OS for the profile of the running account.
  const dir = nonRootPath(uid === undefined ? os.userInfo().homedir : os.homedir(), message, false);
  validateAncestry(dir, uid, message);
  if (uid !== undefined) {
    const stat = fs.lstatSync(dir);
    if (stat.uid !== uid || (stat.mode & 0o022)) throw new Error(message);
  }
  return fs.realpathSync.native(dir);
}

function darwinTempRoot(uid) {
  const message = 'Unsafe macOS user temporary directory';
  const requested = childProcess.execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], {
    cwd: '/', env: {}, encoding: 'utf8', timeout: 100, maxBuffer: 4096, killSignal: 'SIGKILL'
  }).trim();
  const dir = nonRootPath(requested, message, true);
  validateAncestry(dir, uid, message);
  if (!privateDirectory(dir, uid, false)) throw new Error(message);
  return dir;
}

function requireOutsideProject(dir, checkout) {
  const relative = path.relative(checkout, dir);
  if (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..') {
    throw new Error('Unsafe storage directory inside the project');
  }
}

/** Allocate an isolated Git scratch directory with the same trusted parents. */
function makePrivateScratch(root) {
  const uid = process.getuid?.();
  const checkout = fs.realpathSync.native(root);
  const parents = [() => homeRoot(uid)];
  if (uid !== undefined) parents.unshift(() => tempRoot(uid));
  if (process.platform === 'darwin') parents.push(() => darwinTempRoot(uid));

  let firstError;
  for (const resolve of parents) {
    try {
      const dir = resolve();
      requireOutsideProject(dir, checkout);
      return fs.mkdtempSync(path.join(dir, 'godpowers-git-'));
    } catch (error) {
      firstError ??= error;
    }
  }
  throw firstError;
}

function privateDirectoryStat(stat, uid) {
  return stat?.isDirectory() && (uid === undefined || (stat.uid === uid && (stat.mode & 0o077) === 0));
}

function privateDirectory(dir, uid, create) {
  if (create) {
    try {
      fs.mkdirSync(dir, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  return privateDirectoryStat(fs.lstatSync(dir, { throwIfNoEntry: false }), uid);
}

/** Check the bigint stat for a regular, private file with no other links. */
function privateFile(stat, uid) {
  return stat?.isFile() && stat.nlink === 1n
    && (uid === undefined || (stat.uid === BigInt(uid) && (stat.mode & 0o077n) === 0n));
}

module.exports = {
  tempRoot, homeRoot, darwinTempRoot, requireOutsideProject, makePrivateScratch,
  privateDirectory, privateDirectoryStat, privateFile
};
