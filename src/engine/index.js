// Test entry point, not a barrel: do not import this from app code.
// Node 22 resolves `node --test src/engine/` as a module path (this file) rather than scanning the
// folder, so every suite must be imported here or CI silently skips it. Newer Node versions scan
// the folder instead; `npm test` uses a glob that works on both.
import './allocate.test.mjs'
import './scenario.test.mjs'
import './scenarioStore.test.mjs'
import './goal.test.mjs'
import './city.test.mjs'
