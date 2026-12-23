import { execFile } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

// Every value comes from a JSON file, never from the command line or the script text. The mail is
// only displayed: there is no Send here on purpose. Outlook adds the user's signature when the
// mail is shown; the text goes in front of it. Reading the body can be refused by Outlook's
// security: the mail then opens without the signature.
const SCRIPT = `param([string]$DataPath)
$ErrorActionPreference = "Stop"
$d = [IO.File]::ReadAllText($DataPath, [Text.Encoding]::UTF8) | ConvertFrom-Json
try { $ol = New-Object -ComObject Outlook.Application } catch { [Console]::Error.WriteLine("NO_OUTLOOK"); exit 3 }
$m = $ol.CreateItem(0)
$m.Subject = [string]$d.subject
foreach ($f in $d.files) { [void]$m.Attachments.Add([string]$f) }
$m.Display()
$body = ""
try { $body = [string]$m.HTMLBody } catch { }
$i = [regex]::Match($body, "(?i)<body[^>]*>")
if ($i.Success) { $m.HTMLBody = $body.Insert($i.Index + $i.Length, [string]$d.html) }
else { $m.HTMLBody = "<html><body>" + [string]$d.html + "</body></html>" }
try { $m.GetInspector().Activate() } catch { }
`

/** Opens a new mail in classic Outlook with the files attached. Never sends it. */
export async function openOutlookMail(mail: {
  subject: string
  html: string
  files: string[]
}): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'vc_mail_'))
  try {
    const script = join(dir, 'mail.ps1')
    const data = join(dir, 'mail.json')
    writeFileSync(script, SCRIPT, 'utf-8')
    writeFileSync(data, JSON.stringify(mail), 'utf-8')
    await execFileAsync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-DataPath', data],
      { timeout: 120000, windowsHide: true }
    )
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr || '')
    throw new Error(
      stderr.includes('NO_OUTLOOK')
        ? 'Outlook could not be started. The email needs classic Outlook on this PC (the new Outlook app cannot be used).'
        : 'The email could not be opened in Outlook. Open Outlook first, check that it has an email account and is not waiting for an answer, then try again.',
      { cause: err }
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
