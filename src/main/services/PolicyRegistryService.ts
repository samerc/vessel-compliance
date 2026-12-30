import XLSX from 'xlsx-js-style'
import { existsSync } from 'fs'
import { nextPolicySerial, parsePolicyNumber } from '../../shared/policyNumber'
import type { PolicyRegisterCheck } from '../../shared/policyNumber'
import {
  assertNotOpen,
  checkExcelCom,
  readWorkbook,
  runPowerShellScript
} from './QuotationRegistryService'

/**
 * The office's register of policies (Excel), shared by the policies of the app and those made in
 * Word: the next number is read from it and its row is written. The columns are found by their
 * titles, so their order is free; one the app does not know stays empty.
 */

/** What is known of the policy, one value per kind of column */
export interface PolicyRegisterRow {
  date: Date
  cover: string
  vessel: string
  imo: string
  vesselType: string
  insured: string
  broker: string
  from: string
  to: string
  premium: number | null
  currency: string
  quotation: string
}
type Kind = 'number' | 'serial' | keyof PolicyRegisterRow

const TITLES: [Kind, RegExp][] = [
  ['number', /^(policy|pol\.?)( ?(no|number|nr|ref|reference)\b.*| ?#)?$/],
  ['serial', /^(seq|serial)/],
  ['quotation', /quot/],
  ['imo', /^imo/],
  ['vesselType', /^(vessel|ship) type$|^type of (vessel|ship)$/],
  ['vessel', /^(vessel|ship)s?( name)?$|^name of (vessel|ship)$/],
  ['cover', /^(branch|cover|class|line|policy type|type|type of (policy|cover|insurance))$/],
  ['insured', /^(assured|insured|managers?|owners?|registered owners?)s?( name)?$/],
  ['broker', /broker|customer|client|producer/],
  ['from', /^(inception|start|from|effective|period from)( date)?$/],
  ['to', /^(expiry|expiration|end|to|until|period to)( date)?$/],
  ['premium', /^(annual |gross )?premium$/],
  ['currency', /^(currency|curr?\.?|ccy)$/],
  ['date', /^(date|issue date|date of issue|issued( on)?)$/]
]
const titleOf = (v: unknown): string =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[\s_]+/g, ' ')
    .replace(/[:*]+$/, '')
    .trim()

interface Sheet {
  name: string
  columns: Partial<Record<Kind, number>>
  unknown: string[]
  titles: Partial<Record<Kind, string>>
  numbers: string[]
  /** 0-based: the row after the last one with anything in a known column */
  newRow: number
}

function readSheet(name: string, ws: XLSX.WorkSheet | undefined): Sheet | null {
  if (!ws?.['!ref']) return null
  const range = XLSX.utils.decode_range(ws['!ref'])
  const at = (r: number, c: number): unknown => ws[XLSX.utils.encode_cell({ r, c })]?.v
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15); r++) {
    const columns: Sheet['columns'] = {}
    const titles: Sheet['titles'] = {}
    const unknown: string[] = []
    for (let c = range.s.c; c <= range.e.c; c++) {
      const title = titleOf(at(r, c))
      if (!title) continue
      const kind = TITLES.find(([k, re]) => columns[k] === undefined && re.test(title))?.[0]
      if (kind) {
        columns[kind] = c
        titles[kind] = String(at(r, c)).trim()
      } else unknown.push(String(at(r, c)).trim())
    }
    // The row of titles: the policy number and at least one more
    if (columns.number === undefined || Object.keys(columns).length < 2) continue
    const numbers: string[] = []
    let last = r
    const known = Object.values(columns)
    for (let i = r + 1; i <= range.e.r; i++) {
      const n = String(at(i, columns.number) ?? '').trim()
      if (n) numbers.push(n)
      if (known.some((c) => String(at(i, c) ?? '').trim())) last = i
    }
    return { name, columns, unknown, titles, numbers, newRow: last + 1 }
  }
  return null
}

/** The sheet to write in (this year's, or the only one) and every number of the register */
async function readRegister(filePath: string): Promise<{ sheet: Sheet; numbers: string[] }> {
  if (!existsSync(filePath)) throw new Error('The register of policies cannot be reached')
  const wb = await readWorkbook(filePath, {})
  const sheets = wb.SheetNames.flatMap((n) => readSheet(n, wb.Sheets[n]) || [])
  if (!sheets.length)
    throw new Error('The register has no column titled Policy Number: nothing was written')
  const year = String(new Date().getFullYear())
  const sheet =
    sheets.find((s) => s.name.trim() === year) ||
    sheets.find((s) => s.name.includes(year)) ||
    (sheets.length === 1 && !/\b20\d\d\b/.test(sheets[0].name) ? sheets[0] : null)
  if (!sheet) throw new Error(`The register has no sheet for ${year} yet`)
  return { sheet, numbers: sheets.flatMap((s) => s.numbers) }
}

export async function checkPolicyRegister(
  filePath: string,
  code: string,
  used: string[]
): Promise<PolicyRegisterCheck> {
  const { sheet, numbers } = await readRegister(filePath)
  const last = numbers
    .filter((n) => parsePolicyNumber(n)?.code.slice(2) === code.slice(2))
    .sort((a, b) => parsePolicyNumber(a)!.serial - parsePolicyNumber(b)!.serial)
    .pop()
  return {
    sheet: sheet.name,
    last: last || '',
    next: code + String(nextPolicySerial(numbers, used, code)).padStart(4, '0'),
    fills: Object.values(sheet.titles),
    leaves: sheet.unknown
  }
}

const excelDate = (iso: string): number | null => {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || '')
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569 : null
}

/** Takes the next number: writes its row and gives it back. Never called twice at once (lock) */
export async function takePolicyNumber(
  filePath: string,
  letter: string,
  code: string,
  used: string[],
  row: PolicyRegisterRow
): Promise<string> {
  const { sheet, numbers } = await readRegister(filePath)
  const serial = nextPolicySerial(numbers, used, code)
  const number = `${letter}${code}${String(serial).padStart(4, '0')}`
  await assertNotOpen(filePath)
  // The office's file is only written by Excel itself: its formats and formulas stay
  if (!(await checkExcelCom())) throw new Error('Excel is needed on this PC to write the register')

  const day = row.date
  const values: Record<Kind, { v: string | number | null; date?: boolean }> = {
    number: { v: number },
    serial: { v: serial },
    date: {
      v: Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86400000 + 25569,
      date: true
    },
    from: { v: excelDate(row.from), date: true },
    to: { v: excelDate(row.to), date: true },
    cover: { v: row.cover },
    vessel: { v: row.vessel },
    imo: { v: row.imo },
    vesselType: { v: row.vesselType },
    insured: { v: row.insured },
    broker: { v: row.broker },
    premium: { v: row.premium },
    currency: { v: row.currency },
    quotation: { v: row.quotation }
  }
  const cells = (Object.entries(sheet.columns) as [Kind, number][]).flatMap(([k, c]) => {
    const { v, date } = values[k]
    return v === null || v === '' ? [] : [{ col: c + 1, value: v, date: !!date }]
  })
  const ps = `
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
try {
  $wb = $excel.Workbooks.Open([string]$d.filePath)
  if ($wb.ReadOnly) { throw 'the register is open in Excel on some PC' }
  $ws = $wb.Sheets.Item([string]$d.sheetName)
  $r = [int]$d.row
  if ([string]$ws.Cells.Item($r, [int]$d.numberCol).Value2) { throw 'the register was changed meanwhile, try again' }
  $lo = $ws.Cells.Item($r - 1, [int]$d.numberCol).ListObject
  if ($lo -and ($lo.Range.Row + $lo.Range.Rows.Count) -eq $r) {
    $lo.Resize($ws.Range($lo.Range.Cells.Item(1, 1), $ws.Cells.Item($r, $lo.Range.Column + $lo.Range.Columns.Count - 1)))
  }
  foreach ($c in @($d.cells)) {
    $cell = $ws.Cells.Item($r, [int]$c.col)
    if ($c.value -is [string]) { $cell.Value2 = [string]$c.value } else { $cell.Value2 = [double]$c.value }
    if ($c.date -and $cell.NumberFormat -eq 'General') { $cell.NumberFormat = 'dd/mm/yyyy' }
  }
  $wb.Save()
  $wb.Close()
  Write-Output 'OK'
} catch {
  if ($wb) { $wb.Close($false) }
  Write-Output "ERR:$($_.Exception.Message)"
} finally {
  $excel.Quit()
  [System.Runtime.Interopservices.Marshal]::ReleaseComObject($excel) | Out-Null
}
`
  try {
    const result = await runPowerShellScript(ps, {
      filePath,
      sheetName: sheet.name,
      row: sheet.newRow + 1,
      numberCol: sheet.columns.number! + 1,
      cells
    })
    if (!result.startsWith('OK'))
      throw new Error(result.replace(/^ERR:/, '') || 'no answer from Excel')
  } catch (err) {
    // Saved, then Excel hung on closing: the number is taken all the same
    const saved = await readRegister(filePath).catch(() => null)
    if (!saved?.numbers.includes(number)) throw err
  }
  return number
}
