import type { CellHookData, RowInput } from 'jspdf-autotable'
import { getReportSettings } from '../services/ReportSettingsService'
import { formatDate, formatDateISO } from '../utils/dateUtils'
import { saveFile } from '../utils/saveFile'
import { addUp, cellText, countOf, linesOf, totalText, type Column, type Result } from './engine'
import type { Item } from './fields'

export interface ReportPrint {
  title: string
  /** What the report covers, in words (filters, which policies) */
  about: string[]
  result: Result
}

const fileName = (title: string, ext: string): string =>
  `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${formatDateISO()}.${ext}`

// ── Excel ──

type XCell = {
  t: 's' | 'n'
  v: string | number
  z?: string
  s?: Record<string, unknown>
} | null

const MONEY = '#,##0.00'
const figure = (n: number, money: boolean): XCell => {
  const v = Math.round(n * 100) / 100
  return { t: 'n', v, z: money || !Number.isInteger(v) ? MONEY : '#,##0' }
}

/** Days since 30/12/1899, how Excel keeps a date */
const serial = (iso: string): number =>
  Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86400000 + 25569

export async function exportExcel(p: ReportPrint): Promise<string> {
  const XLSX = await import('xlsx-js-style')
  const { result } = p
  const { columns } = result

  // Amounts are real numbers: a column with two currencies becomes one column per currency
  const parts: { col: Column; i: number; currency?: string }[] = columns.flatMap((col, i) => {
    if (col.field.type !== 'money' || col.mode === 'count') return [{ col, i }]
    const found = new Set<string>()
    for (const g of result.groups)
      for (const r of g.rows) for (const x of r.cells[i]) if (x.v !== null && x.c) found.add(x.c)
    return [...found]
      .sort()
      .reverse()
      .map((currency) => ({ col, i, currency }))
      .concat(found.size ? [] : ([{ col, i }] as never))
  })

  const cell = (part: (typeof parts)[number], items: Item[], line?: number): XCell => {
    const { col, currency } = part
    const { field } = col
    const mine = currency ? items.map((x) => (x.c === currency ? x : { ...x, v: null })) : items
    if (field.link && col.mode === 'count') {
      const n = countOf(field, items)
      return n ? { t: 'n', v: n } : null
    }
    if (field.sum) {
      const by = addUp(mine)
      return by.length
        ? figure(
            by.reduce((a, [, n]) => a + n, 0),
            field.type === 'money'
          )
        : null
    }
    const have = (line === undefined ? mine : mine.slice(line, line + 1)).filter(
      (x) => x.v !== null && x.v !== ''
    )
    if (!have.length) return null
    if (have.length === 1) {
      const v = have[0].v as string | number
      if (field.type === 'date') return { t: 'n', v: serial(String(v)), z: 'dd/mm/yyyy' }
      if (field.type === 'money' || field.type === 'number')
        return figure(Number(v), field.type === 'money')
      if (field.type === 'year') return { t: 'n', v: Number(v), z: '0' }
    }
    const t = cellText(col, mine, line)
    return t ? { t: 's', v: t } : null
  }

  const bold = { font: { bold: true } }
  const headStyle = {
    font: { bold: true, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: '1C345F' } },
    alignment: { vertical: 'center', wrapText: true }
  }
  const grid: XCell[][] = [
    parts.map(({ col, currency }) => ({
      t: 's',
      v: currency ? `${col.label} (${currency})` : col.label,
      s: headStyle
    }))
  ]
  const totals = (label: string, list: Result['totals']): XCell[] =>
    parts.map((part, n) => {
      const t = list[part.i]
      const v =
        t?.kind === 'number'
          ? t.n
          : t?.kind === 'money'
            ? t.by.find(([c]) => c === (part.currency || ''))?.[1]
            : undefined
      if (v !== undefined) return { ...figure(v, t?.kind === 'money'), s: bold } as XCell
      return n === 0 ? { t: 's', v: label, s: bold } : null
    })

  for (const g of result.groups) {
    if (result.grouped)
      grid.push([
        {
          t: 's',
          v: `${result.groupLabel}: ${g.label}`,
          s: { ...bold, fill: { fgColor: { rgb: 'E8EEF7' } } }
        }
      ])
    for (const r of g.rows)
      linesOf(columns, r).forEach((line, n) => {
        grid.push(
          parts.map((part) => {
            const at = line[part.i]
            if (at) return cell(part, r.cells[part.i], at.line)
            // Text is repeated on every line, so the list can be filtered; amounts are not
            const { col } = part
            return n > 0 && col.mode !== 'lines' && !col.figure ? cell(part, r.cells[part.i]) : null
          })
        )
      })
    if (result.grouped) grid.push(totals(result.counted(g.rows.length), g.totals))
  }
  const last = grid.length
  grid.push(totals(result.totalLabel, result.totals))

  const ws: Record<string, unknown> = {}
  const widths = parts.map(() => 8)
  grid.forEach((row, r) =>
    row.forEach((c, i) => {
      if (!c) return
      ws[XLSX.utils.encode_cell({ r, c: i })] = c
      // The group lines run over the next cells
      if (result.grouped && row.length === 1) return
      const len = c.z === 'dd/mm/yyyy' ? 10 : typeof c.v === 'number' ? 13 : c.v.length
      widths[i] = Math.max(widths[i], Math.min(len + 2, 50))
    })
  )
  const end = { r: grid.length - 1, c: parts.length - 1 }
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: end })
  ws['!cols'] = widths.map((wch) => ({ wch }))
  if (!result.grouped)
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: last - 1, c: end.c } })
    }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Report')
  const about = XLSX.utils.aoa_to_sheet([
    [p.title],
    ...p.about.map((a) => [a]),
    [`Made on ${formatDate(new Date())}`]
  ])
  about['!cols'] = [{ wch: 100 }]
  XLSX.utils.book_append_sheet(wb, about, 'About this report')
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  return saveFile(new Blob([out]), fileName(p.title, 'xlsx'))
}

// ── PDF ──

/** The PDF's own fonts only hold Western letters: the nearest letter instead of a broken sign */
const western = (c: string): boolean => c.charCodeAt(0) < 256 || '‘’“”–—•…€™'.includes(c)
const pdfText = (s: string): string =>
  [...s]
    .map((c) => {
      if (western(c)) return c
      if (c === 'ı') return 'i'
      const plain = c.normalize('NFD').charAt(0)
      return western(plain) ? plain : '?'
    })
    .join('')

export async function exportPdf(p: ReportPrint): Promise<string> {
  const { default: jsPDF } = await import('jspdf')
  const { default: autoTable } = await import('jspdf-autotable')
  const s = await getReportSettings()
  const { result } = p
  const { columns } = result

  const right = (i: number): 'right' | 'left' => (columns[i].figure ? 'right' : 'left')
  const body: RowInput[] = []
  const totalRow = (label: string, list: Result['totals'], strong: boolean): RowInput =>
    columns.map((c, i) => ({
      content: pdfText(totalText(c.field, list[i]).join('\n') || (i === 0 ? label : '')),
      styles: {
        halign: right(i),
        fontStyle: 'bold' as const,
        fillColor: strong ? ([226, 232, 242] as [number, number, number]) : false
      }
    })) as RowInput
  // Real text widths decide the column widths, portrait or landscape, and the letter size
  const probe = new jsPDF()
  probe.setFontSize(8.5)
  probe.setFont('helvetica', 'bold')
  const widest = (t: string): number =>
    Math.max(0, ...t.split(/\s+/).map((w) => probe.getTextWidth(w)))
  const pad = 4
  const widths = columns.map((c) => widest(pdfText(c.label)))
  const totalWidths = (list: Result['totals']): void =>
    columns.forEach((c, i) => {
      for (const t of totalText(c.field, list[i]))
        widths[i] = Math.max(widths[i], probe.getTextWidth(t))
    })
  const texts: { i: number; t: string }[] = []
  for (const g of result.groups) {
    if (result.grouped)
      body.push([
        {
          content: pdfText(`${result.groupLabel}: ${g.label}`),
          colSpan: columns.length,
          styles: { fontStyle: 'bold', fillColor: [238, 242, 248] }
        }
      ])
    for (const r of g.rows)
      for (const line of linesOf(columns, r))
        body.push(
          columns.map((c, i) => {
            const at = line[i]
            const content = at ? pdfText(cellText(c, r.cells[i], at.line)) : ''
            if (content) texts.push({ i, t: content })
            return { content, styles: { halign: right(i) } }
          })
        )
    if (result.grouped) body.push(totalRow(result.counted(g.rows.length), g.totals, false))
  }
  body.push(totalRow(result.totalLabel, result.totals, true))

  for (const g of result.groups) if (result.grouped) totalWidths(g.totals)
  totalWidths(result.totals)
  probe.setFont('helvetica', 'normal')
  for (const { i, t } of texts) {
    // Figures stay on one line; text may wrap from 42 mm, and a word (an email) from 60
    const full = probe.getTextWidth(t)
    const w = columns[i].figure ? full : Math.max(Math.min(full, 42), Math.min(widest(t), 60))
    widths[i] = Math.max(widths[i], w)
  }
  const need = widths.reduce((a, w) => a + w + pad, 0)
  const landscape = need > 182
  const room = landscape ? 269 : 182
  const fontSize = Math.max(5.5, 8.5 * Math.min(1, room / need))

  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait' })
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const primary = s.primaryColor || [28, 52, 95]
  const m = 14
  const band = (): void => {
    doc.setFillColor(primary[0], primary[1], primary[2])
    doc.rect(0, 0, pw, 16, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.text(pdfText(s.companyName || ''), m, 10.3)
  }
  band()
  doc.setTextColor(30, 40, 55)
  doc.setFontSize(14)
  const title = doc.splitTextToSize(pdfText(p.title), pw - 2 * m) as string[]
  doc.text(title, m, 26)
  let y = 26 + (title.length - 1) * 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(95, 105, 120)
  for (const a of p.about) {
    const lines = doc.splitTextToSize(pdfText(a), pw - 2 * m) as string[]
    doc.text(lines, m, y + 5)
    y += lines.length * 4
  }
  autoTable(doc, {
    head: [columns.map((c, i) => ({ content: pdfText(c.label), styles: { halign: right(i) } }))],
    body,
    startY: y + 7,
    margin: { left: m, right: m, top: 22, bottom: 16 },
    styles: {
      fontSize,
      cellPadding: fontSize > 7 ? 1.8 : 1.2,
      overflow: 'linebreak',
      textColor: 40
    },
    headStyles: { fillColor: primary, textColor: 255, fontStyle: 'bold' },
    theme: 'plain',
    didDrawCell: (d: CellHookData) => {
      if (d.section !== 'body') return
      doc.setDrawColor(222, 227, 234)
      doc.setLineWidth(0.1)
      doc.line(
        d.cell.x,
        d.cell.y + d.cell.height,
        d.cell.x + d.cell.width,
        d.cell.y + d.cell.height
      )
    },
    rowPageBreak: 'avoid',
    columnStyles: Object.fromEntries(
      widths.map((w, i) => [i, { cellWidth: ((w + pad) / need) * room }])
    )
  })
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    if (i > 1) band()
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(130, 138, 150)
    doc.text(pdfText(s.footerText || ''), m, ph - 8)
    doc.text(`${formatDate(new Date())}   Page ${i} of ${pages}`, pw - m, ph - 8, {
      align: 'right'
    })
  }
  return saveFile(doc.output('blob'), fileName(p.title, 'pdf'))
}
