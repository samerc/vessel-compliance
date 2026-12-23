import { readFileSync } from 'fs'
import { basename, extname } from 'path'
import { PDFDocument, degrees } from 'pdf-lib'
import { canJoin } from '../../shared/documentFiling'

/** How a JPEG is turned (EXIF orientation), in degrees clockwise */
export function jpegTurn(b: Buffer): number {
  let at = 2
  while (at + 4 < b.length && b[at] === 0xff) {
    const marker = b[at + 1]
    const size = b.readUInt16BE(at + 2)
    if (marker === 0xda) break
    if (marker === 0xe1 && b.toString('latin1', at + 4, at + 8) === 'Exif') {
      const t = at + 10
      const end = Math.min(b.length, at + 2 + size)
      if (t + 8 > end) return 0
      const le = b.toString('latin1', t, t + 2) === 'II'
      const u16 = (o: number): number => (le ? b.readUInt16LE(o) : b.readUInt16BE(o))
      const dir = t + (le ? b.readUInt32LE(t + 4) : b.readUInt32BE(t + 4))
      if (dir + 2 > end) return 0
      for (let i = 0, n = u16(dir); i < n; i++) {
        const e = dir + 2 + i * 12
        if (e + 12 > end) return 0
        if (u16(e) === 0x0112) return { 3: 180, 6: 90, 8: 270 }[u16(e + 8)] || 0
      }
      return 0
    }
    at += 2 + size
  }
  return 0
}

/** Several PDFs and pictures (JPG, PNG) as one PDF, in the given order */
export async function joinFiles(paths: string[]): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  for (const p of paths) {
    const name = basename(p)
    if (!canJoin(p)) throw new Error(`${name} cannot be joined: only PDF, JPG and PNG files can`)
    const data = readFileSync(p)
    if (extname(p).toLowerCase() === '.pdf') {
      const load = (): Promise<PDFDocument> =>
        PDFDocument.load(data).catch((e) => {
          throw new Error(
            /encrypt/i.test(String(e?.message))
              ? `${name} is protected, so it cannot be joined`
              : `${name} could not be read, so it cannot be joined`
          )
        })
      let pdf = await load()
      // Typed form fields become part of the page: copied as fields they can come out empty
      try {
        const form = pdf.getForm()
        if (form.getFields().length) form.flatten()
      } catch {
        pdf = await load()
      }
      const pages = await out.copyPages(pdf, pdf.getPageIndices())
      pages.forEach((x) => out.addPage(x))
    } else {
      const png = extname(p).toLowerCase() === '.png'
      const image = await (png ? out.embedPng(data) : out.embedJpg(data)).catch(() => {
        throw new Error(`${name} could not be read, so it cannot be joined`)
      })
      // As wide as an A4 page (its long side, when the picture lies on its side)
      const scale = (image.width > image.height ? 842 : 595) / image.width
      const page = out.addPage([image.width * scale, image.height * scale])
      page.drawImage(image, {
        x: 0,
        y: 0,
        width: image.width * scale,
        height: image.height * scale
      })
      if (!png) page.setRotation(degrees(jpegTurn(data)))
    }
  }
  return out.save()
}
