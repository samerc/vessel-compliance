import { parentPort } from 'worker_threads'
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import type { PDFParse as PDFParseType } from 'pdf-parse'
import * as mammoth from 'mammoth'
import { parseDefectTables, parseDefectText, type ParsedDefect } from './defectParser'

// Condition-survey defect import: Word files are read from their tables (exact), PDFs from text.
// The parsing rules live in defectParser.ts.
// Runs as an Electron utility process (process.parentPort, messages wrapped in { data }); the
// worker_threads port is kept for running it standalone in tests.
// pdf.js only takes its Node.js code path (polyfills, in-process worker) when it believes it runs in
// Node; it treats any Electron process whose process.type is not 'browser' as a web page. This is an
// isolated utility process with no DOM, so hide the Electron process type BEFORE pdf-parse loads.
if (process.type && process.type !== 'browser') {
  try {
    Object.defineProperty(process, 'type', { value: undefined, configurable: true, writable: true })
  } catch {
    /* keep going */
  }
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PDFParse } = require('pdf-parse') as { PDFParse: typeof PDFParseType }
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createCanvas, loadImage } = require('@napi-rs/canvas') as typeof import('@napi-rs/canvas')

interface ParseRequest {
  filePath: string
  /** 'text': only the file's text (document filing guesses the type from it) */
  mode?: 'defects' | 'text' | 'render'
  /** 'text': characters returned at most (default TEXT_LIMIT) */
  limit?: number
  /** 'render': page (from 1) of a PDF, or a picture, drawn as displayed into this PNG file */
  page?: number
  width?: number
  outPath?: string
}

/** Text a filed document is matched on: enough for its title, not the whole file */
const TEXT_LIMIT = 6000
interface UtilityPort {
  on: (ev: 'message', cb: (e: { data: unknown }) => void) => void
  postMessage: (m: unknown) => void
}
// Only set in an Electron utility process (undefined when run standalone with worker_threads)
const utilityPort = process.parentPort as UtilityPort | undefined
const port = {
  on: (cb: (msg: ParseRequest) => void): void => {
    if (utilityPort) utilityPort.on('message', (e) => cb(e.data as ParseRequest))
    else parentPort?.on('message', cb)
  },
  post: (m: unknown): void => {
    if (utilityPort) utilityPort.postMessage(m)
    else parentPort?.postMessage(m)
  },
  close: (): void => {
    if (!utilityPort) parentPort?.close()
  }
}

port.on(async ({ filePath, mode, limit, page, width, outPath }) => {
  try {
    const ext = path.extname(filePath).toLowerCase()
    const buffer = fs.readFileSync(filePath)
    let defects: ParsedDefect[]

    if (mode === 'render' && ext !== '.pdf') {
      const img = await loadImage(buffer)
      const w = width || img.width
      const h = Math.round((img.height * w) / img.width)
      const canvas = createCanvas(w, h)
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, w, h)
      if (outPath) fs.writeFileSync(outPath, canvas.toBuffer('image/png'))
      port.post({ success: true, pageCount: 1 })
      port.close()
      if (utilityPort) setTimeout(() => process.exit(0), 1000)
      return
    }

    if (mode === 'render') {
      // Fonts and image decoders of pdf.js, needed for form fields and JPEG 2000 / JBIG2 scans
      const dir = (name: string): string =>
        path
          .join(path.dirname(createRequire(__filename).resolve('pdfjs-dist/package.json')), name)
          .replace(/\\/g, '/') + '/'
      const parser = new PDFParse({
        data: buffer,
        standardFontDataUrl: dir('standard_fonts'),
        cMapUrl: dir('cmaps'),
        wasmUrl: dir('wasm')
      })
      try {
        const shot = await parser.getScreenshot({
          partial: [page || 1],
          desiredWidth: width || 1654,
          imageBuffer: true,
          imageDataUrl: false
        })
        const png = shot.pages[0]?.data
        if (png?.length && outPath) fs.writeFileSync(outPath, Buffer.from(png))
        port.post({ success: !!png?.length, pageCount: shot.total })
      } finally {
        await parser.destroy().catch(() => {})
      }
      port.close()
      if (utilityPort) setTimeout(() => process.exit(0), 1000)
      return
    }

    if (mode === 'text') {
      let text = ''
      if (ext === '.pdf') {
        const parser = new PDFParse({ data: buffer })
        try {
          // The first pages carry the title; scanned pages have no text (empty result)
          text = (await parser.getText({ first: 3 })).text
        } finally {
          await parser.destroy().catch(() => {})
        }
      } else if (ext === '.docx') text = (await mammoth.extractRawText({ buffer })).value
      port.post({ success: true, text: text.slice(0, limit || TEXT_LIMIT) })
      port.close()
      if (utilityPort) setTimeout(() => process.exit(0), 1000)
      return
    }

    if (ext === '.pdf') {
      const parser = new PDFParse({ data: buffer })
      try {
        const { text } = await parser.getText()
        defects = parseDefectText(text)
      } finally {
        await parser.destroy().catch(() => {})
      }
    } else {
      const { value: html } = await mammoth.convertToHtml({ buffer })
      defects =
        parseDefectTables(html) ?? parseDefectText((await mammoth.extractRawText({ buffer })).value)
    }

    if (defects.length === 0) {
      throw new Error(
        'No defects found. Is this the "Deficiencies & Recommendations" page of a condition survey report?'
      )
    }
    port.post({ success: true, defects })
  } catch (error) {
    port.post({ success: false, error: error instanceof Error ? error.message : undefined })
  }
  // One file per process: exit once pdf.js has finished cleaning up (the parent kills it if it lingers)
  port.close()
  if (utilityPort) setTimeout(() => process.exit(0), 1000)
})
