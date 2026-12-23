// First file of every utility process (see workerProcess.ts), argument = the worker to run.
// With a hot-update the workers sit in %APPDATA%, where there is no node_modules: NODE_PATH points
// to the installed app's, but Electron clears Node's module paths at start, so they are set again
// here, before the worker (and its imports) load.
import { createRequire } from 'module'

const nodeRequire = createRequire(__filename)
if (process.env.NODE_PATH) nodeRequire('module').Module._initPaths()
nodeRequire(process.argv[process.argv.length - 1])
