'use strict';

// Inspired by Scriveno's two-pack check. The publish job builds separately.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

function pack(dir, run) {
  fs.mkdirSync(dir);
  // Avoid shell interpolation of paths, including Windows npm.cmd arguments.
  const npm = process.env.npm_execpath;
  const args = ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', dir];
  const result = run(npm ? process.execPath : 'npm', npm ? [npm, ...args] : args, {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000,
    maxBuffer: 4 * 1024 * 1024, killSignal: 'SIGKILL',
    env: { ...process.env, npm_config_update_notifier: 'false' }
  });
  if (result.error) throw new Error('npm pack: ' + result.error.code);
  if (result.status !== 0) throw new Error('npm pack exit ' + (result.signal || result.status));
  let data;
  try { data = JSON.parse(result.stdout); } catch { throw new Error('invalid npm pack JSON'); }
  const entry = Array.isArray(data) && data.length === 1 && data[0];
  if (!entry || !Array.isArray(entry.files) || !entry.files.length) throw new Error('invalid npm pack manifest');
  if (typeof entry.filename !== 'string' || !/^[\w.-]+\.tgz$/.test(entry.filename)) throw new Error('invalid filename');
  const archive = path.join(dir, entry.filename);
  const stat = fs.lstatSync(archive);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw new Error('invalid npm pack archive');
  const manifest = entry.files.map(file => {
    if (!file || typeof file.path !== 'string' || !Number.isSafeInteger(file.size) || !Number.isSafeInteger(file.mode)) {
      throw new Error('invalid manifest entry');
    }
    return JSON.stringify([file.path, file.size, file.mode]);
  }).sort();
  return { name: entry.filename, manifest, hash: createHash('sha256').update(fs.readFileSync(archive)).digest('hex') };
}

function check(run = spawnSync) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-packs-'));
  try {
    const a = pack(path.join(tmp, 'first'), run);
    const b = pack(path.join(tmp, 'second'), run);
    if (a.name !== b.name) throw new Error('npm pack filenames differ');
    for (let i = 0; i < Math.max(a.manifest.length, b.manifest.length); i++) {
      if (a.manifest[i] !== b.manifest[i]) throw new Error(`manifest differs: ${a.manifest[i]} vs ${b.manifest[i]}`);
    }
    if (a.hash !== b.hash) throw new Error('archive SHA-256 differs');
    return a.hash;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (require.main === module) console.log('Two identical packages, SHA-256 ' + check());
module.exports = { check };
