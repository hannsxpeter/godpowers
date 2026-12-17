const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function tempRoot(uid) {
  const requested = os.tmpdir();
  if (!path.isAbsolute(requested)) throw new Error('Unsafe temporary directory');
  const tmp = fs.realpathSync(requested);
  const root = path.parse(tmp).root;
  if (tmp === root) throw new Error('Unsafe temporary directory');
  if (uid === undefined) return tmp;

  // Walk from the root down. In a writable sticky directory only its owner,
  // the entry's owner or root can replace an entry. Reject symlinks and foreign
  // owners so the validated canonical path stays safe to use.
  const ancestors = [];
  for (let dir = tmp; dir !== root; dir = path.dirname(dir)) ancestors.push(dir);
  for (const dir of [root, ...ancestors.reverse()]) {
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || (stat.uid !== 0 && stat.uid !== uid)
        || ((stat.mode & 0o022) && !(stat.mode & 0o1000))) {
      throw new Error('Unsafe temporary directory');
    }
  }
  return tmp;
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
  return stat?.isDirectory() && (uid === undefined || (stat.uid === uid && (stat.mode & 0o077) === 0));
}

/** Check the bigint stat for a regular, private file with no other links. */
function privateFile(stat, uid) {
  return stat?.isFile() && stat.nlink === 1n
    && (uid === undefined || (stat.uid === BigInt(uid) && (stat.mode & 0o077n) === 0n));
}

module.exports = { tempRoot, privateDirectory, privateFile };
