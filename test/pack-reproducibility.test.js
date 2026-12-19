const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { check } = require('../scripts/check-pack-reproducibility');

function trial(second = {}) {
  const destinations = [];
  let runs = 0;
  const run = (executable, args, settings) => {
    assert.equal(executable, process.env.npm_execpath ? process.execPath : 'npm');
    assert.ok(args.includes('--ignore-scripts') && args.includes('--offline'));
    assert.ok(settings.timeout > 0 && settings.maxBuffer > 0);
    const dir = args[args.indexOf('--pack-destination') + 1];
    assert.ok(!destinations.includes(dir));
    destinations.push(dir);
    const changes = runs++ ? second : {};
    const filename = changes.filename || 'demo.tgz';
    const files = [{ path: 'b', size: 10, mode: 420 }, { path: 'a', size: 1, mode: 493 }];
    if (changes.mode) files[1].mode = 420;
    if (runs === 2) files.reverse();
    fs.writeFileSync(path.join(dir, 'demo.tgz'), changes.bytes || 'abc');
    return { status: 0, stdout: JSON.stringify([{ filename, files }]), ...changes.result };
  };
  try {
    const result = check(run);
    assert.equal(runs, 2);
    return result;
  } finally {
    assert.equal(destinations.length, 2);
    for (const dir of destinations) assert.equal(fs.existsSync(dir), false);
  }
}

test('two offline packs match after sorting their manifests', () => {
  assert.match(trial(), /^[0-9a-f]{64}$/);
  assert.match(require('../package.json').scripts['pack:check'], /check-pack-reproducibility/);
});

test('path, manifest, archive and subprocess failures stop the check and clean up', () => {
  assert.throws(() => trial({ filename: '../demo.tgz' }), /filename/);
  assert.throws(() => trial({ mode: true }), /manifest.*a/);
  assert.throws(() => trial({ bytes: 'abd' }), /SHA-256/);
  assert.throws(() => trial({ result: { error: Object.assign(new Error(), { code: 'ETIMEDOUT' }) } }), /ETIMEDOUT/);
  assert.throws(() => trial({ result: { status: 1 } }), /exit 1/);
  for (const stdout of ['invalid', '[]', '[{}]', '[{"filename":"x","files":[]}]']) {
    assert.throws(() => trial({ result: { stdout } }), /invalid|filename/);
  }
});
