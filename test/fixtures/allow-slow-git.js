// A spawned CLI has its own child_process module and mock tracker.
require('../helpers').allowSlowSpawns(require('node:test'));
