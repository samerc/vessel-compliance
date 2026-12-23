import os from 'os'

// Signed scans: the printed text (English) of a page drawn by the scan window. Several pages at a
// time, one OCR engine each. An Electron utility process that stays alive while a scan is read.

// Same workaround as sicOcr.ts: pdf.js / tesseract.js must see plain Node, not Electron
if ((process as unknown as { type?: string }).type) {
  try {
    Object.defineProperty(process, 'type', { value: undefined, configurable: true, writable: true })
  } catch {
    /* keep going */
  }
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createWorker } = require('tesseract.js') as typeof import('tesseract.js')

type Engine = Awaited<ReturnType<typeof createWorker>>
interface Request {
  id: number
  image: Uint8Array
  langPath: string
}

const MAX_ENGINES = Math.min(4, Math.max(1, Math.floor(os.cpus().length / 2)))
const idle: Engine[] = []
const waiting: ((e: Engine) => void)[] = []
let engines = 0

async function takeEngine(langPath: string): Promise<Engine> {
  const free = idle.pop()
  if (free) return free
  if (engines >= MAX_ENGINES) return new Promise((resolve) => waiting.push(resolve))
  engines++
  try {
    return await createWorker('eng', 1, { langPath, gzip: false, cacheMethod: 'none' })
  } catch (e) {
    engines--
    throw e
  }
}
function giveBack(e: Engine): void {
  const next = waiting.shift()
  if (next) next(e)
  else idle.push(e)
}

const port = (
  process as unknown as {
    parentPort: {
      on: (event: 'message', cb: (e: { data: Request }) => void) => void
      postMessage: (msg: unknown) => void
    }
  }
).parentPort

port.on('message', (e) => {
  const { id, image, langPath } = e.data
  void (async () => {
    try {
      const engine = await takeEngine(langPath)
      try {
        const { data } = await engine.recognize(Buffer.from(image))
        port.postMessage({ id, text: data.text || '' })
      } finally {
        giveBack(engine)
      }
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  })()
})
