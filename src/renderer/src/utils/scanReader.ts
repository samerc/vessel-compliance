import type { PDFDocumentProxy } from 'pdfjs-dist'
import { hasPolicyValues, readScanPage } from '../../../shared/scanReading'
import type { ScanPageReading } from '../../../shared/scanReading'
import { BLUE_CARDS } from '../../../shared/scanVessel'

// Reads the pages of an open scan: each is drawn here and its text read by the main process,
// a few at a time.

const AT_ONCE = 4
/** A page not read, or not recognised */
export const UNREAD: ScanPageReading = readScanPage('')

/** The page as a picture `width` pixels wide, turned by `rotate`, and the share of dark pixels */
async function drawPage(
  doc: PDFDocumentProxy,
  page: number,
  width: number,
  rotate = 0
): Promise<{ image: Uint8Array; ink: number; landscape: boolean }> {
  const p = await doc.getPage(page + 1)
  const rotation = (p.rotate + rotate) % 360
  const size = p.getViewport({ scale: 1, rotation })
  const viewport = p.getViewport({ scale: width / size.width, rotation })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await p.render({ canvas, viewport }).promise
  const small = document.createElement('canvas')
  small.width = 400
  small.height = Math.round((400 * canvas.height) / canvas.width)
  const ctx = small.getContext('2d', { willReadFrequently: true })
  let ink = 1
  if (ctx) {
    ctx.drawImage(canvas, 0, 0, small.width, small.height)
    // The edges are left out: a scanner leaves dark borders there
    const m = 16
    const { data } = ctx.getImageData(m, m, small.width - 2 * m, small.height - 2 * m)
    let dark = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1 < 170) dark++
    ink = dark / (data.length / 4)
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92))
  canvas.width = canvas.height = 0
  if (!blob) throw new Error('The page could not be drawn')
  return {
    image: new Uint8Array(await blob.arrayBuffer()),
    ink,
    landscape: size.width > size.height
  }
}

async function textOf(image: Uint8Array): Promise<string> {
  const t: unknown = await window.api.scanReadPage(image)
  if (typeof t !== 'string')
    throw new Error((t as { message?: string } | null)?.message || 'The page could not be read')
  return t
}

const FIRST_WIDTH = 1654
/** A second reading at another size: OCR rarely makes the same mistake twice */
const SECOND_WIDTH = 2100

async function readPage(
  doc: PDFDocumentProxy,
  page: number,
  vessel: boolean
): Promise<ScanPageReading> {
  const drawn = await drawPage(doc, page, FIRST_WIDTH)
  if (drawn.ink < 0.0002) return readScanPage('', true)
  const text = await textOf(drawn.image)
  const letters = (text.match(/[a-z]/gi) || []).length
  const r = readScanPage(text, drawn.ink < 0.004 && letters < 15)
  if (r.blank) return r
  if (!r.kind && !r.pageOf) {
    // Perhaps fed the wrong way round
    for (const turn of drawn.landscape ? [90, 270] : [180]) {
      const turned = readScanPage(
        await textOf((await drawPage(doc, page, FIRST_WIDTH, turn)).image)
      )
      if (turned.kind) return turned
    }
    return r
  }
  // An endorsement's number is one digit beside other print: small sizes read 1 as 4 or 14
  if (r.kind === 'endorsement') {
    const [a, b] = await Promise.all(
      [SECOND_WIDTH, 2400].map(async (w) => textOf((await drawPage(doc, page, w)).image))
    )
    const large = readScanPage(a, false, b)
    return large.kind === 'endorsement' ? large : { ...r, endorsementNumber: '' }
  }
  // Their amounts and dates are used
  if (
    r.kind === 'debit' ||
    (r.kind === 'policy' && hasPolicyValues(text)) ||
    // The call sign and the tonnage, and the line of the vessel
    (vessel && ((r.kind && BLUE_CARDS.includes(r.kind)) || /\bINSURED\s+VESSEL\b/.test(text)))
  )
    return readScanPage(text, false, await textOf((await drawPage(doc, page, SECOND_WIDTH)).image))
  return r
}

/** Every page's reading (`known` = the vessel's policy numbers); a page that failed counts as not recognised. Null = stopped */
export async function readScan(
  doc: PDFDocumentProxy,
  known: string[],
  /** The vessel's own details are wanted too */
  vessel: boolean,
  isAlive: () => boolean,
  onProgress: (done: number) => void,
  /** The first pages' readings when they are there already: only the others are read */
  have: ScanPageReading[] = []
): Promise<{ pages: ScanPageReading[]; failed: number } | null> {
  const pages: ScanPageReading[] = Array.from({ length: doc.numPages }, (_, i) => have[i] || UNREAD)
  let next = have.length
  let done = 0
  let failed = 0
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, pages.length) }, async () => {
      while (next < pages.length && isAlive()) {
        const i = next++
        try {
          pages[i] = await readPage(doc, i, vessel)
        } catch (e) {
          failed++
          console.error('[scan] page not read', i + 1, e)
        }
        if (isAlive()) onProgress(++done)
      }
    })
  )
  // A new policy number on a single page: read again before believing it
  for (const [i, p] of pages.entries()) {
    const n = p.policyNumber
    if (i < have.length || !n || known.includes(n) || p.texts.length > 1 || !isAlive()) continue
    if (pages.filter((x) => x.policyNumber === n).length > 1) continue
    try {
      pages[i] = readScanPage(
        pages[i].texts[0],
        false,
        await textOf((await drawPage(doc, i, SECOND_WIDTH)).image)
      )
    } catch {
      /* the first reading stays */
    }
  }
  return isAlive() ? { pages, failed } : null
}
