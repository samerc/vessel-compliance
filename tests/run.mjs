// npm test: the rules shared by both processes, with invented papers. esbuild comes with Vite
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = import.meta.dirname
const out = mkdtempSync(join(tmpdir(), 'vc-tests-'))
try {
  await build({
    entryPoints: readdirSync(here)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => join(here, f)),
    bundle: true,
    platform: 'node',
    format: 'esm',
    outdir: out,
    outExtension: { '.js': '.mjs' },
    logLevel: 'error'
  })
  const files = readdirSync(out).map((f) => join(out, f))
  process.exitCode = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status
} finally {
  rmSync(out, { recursive: true, force: true })
}
