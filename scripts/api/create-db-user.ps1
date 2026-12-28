<#
  Creates the database user of the Vessel Compliance API (see .claude/docs/api.md) and writes
  api-db-config.json next to this script, to be copied to the laptop as db\api-db-config.json.

  Run it on the database server as an ordinary Windows user (no Windows administrator rights):
      powershell -ExecutionPolicy Bypass -File create-db-user.ps1
  It asks for a DATABASE administrator login (MariaDB / MySQL, e.g. root), which is not stored.

  The user vc_api can read the tables the API's checks need and add rows to api_requests.
  It cannot change or delete anything. Running the script again gives it a new password.
  To remove it:  powershell -ExecutionPolicy Bypass -File create-db-user.ps1 -Remove
  After an update that needs more rights (password and config file stay):
                 powershell -ExecutionPolicy Bypass -File create-db-user.ps1 -GrantsOnly
#>
param(
  # mysql.exe or mariadb.exe, when it is not found by itself
  [string]$Client,
  # The database server as this script reaches it
  [string]$DbHost = 'localhost',
  [int]$Port = 3306,
  [string]$Database = 'vessel_compliance',
  [string]$AdminUser,
  # For a database administrator without a password
  [switch]$NoPassword,
  # Where the API connects from, e.g. 192.168.10.% (the laptop's network)
  [string]$ClientHost,
  # The address the laptop uses to reach this database server
  [string]$ServerAddress,
  [switch]$Remove,
  # Only give the existing user the rights of this version: its password stays as it is
  [switch]$GrantsOnly
)
$ErrorActionPreference = 'Stop'

$Tables = @(
  'api_requests', 'vessels', 'flag_states', 'vessel_types', 'classification_societies', 'fleets',
  'entities', 'vessel_assureds', 'policy_types', 'policy_type_conditions',
  'policy_type_characteristics', 'vessel_dynamic_policies', 'vessel_policy_values',
  'vessel_policy_assureds', 'policy_documents', 'condition_surveys', 'condition_survey_types',
  'survey_defects', 'survey_attachments', 'surveyors',
  # Survey files: where the vessel's folder is, and what is already attached
  'vessel_documents', 'defect_attachments',
  # Draft quotations: the settings they are filled from (none holds a password)
  'app_settings', 'vessel_classifications', 'assured_roles', 'trading_excluded_countries',
  'pi_warranties', 'pi_warranty_tag_assignments', 'pi_warranty_sets', 'pi_warranty_set_items',
  'pi_clauses', 'pi_additional_clauses', 'pi_additional_clause_sets',
  'pi_additional_clause_set_items', 'pi_text_deductibles', 'pi_deductibles', 'pi_exclusions',
  'pi_exclusion_vessel_type_map', 'hull_clauses', 'hull_clause_conditions',
  'hull_additional_conditions', 'hull_additional_condition_clauses', 'hull_agreed_value_texts',
  'premium_text_templates'
)

function Find-Client {
  foreach ($name in 'mariadb.exe', 'mysql.exe') {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
  }
  $patterns = @(
    "$env:ProgramFiles\MariaDB*\bin", "$env:ProgramFiles\MySQL\*\bin",
    "${env:ProgramFiles(x86)}\MariaDB*\bin", "${env:ProgramFiles(x86)}\MySQL\*\bin",
    'C:\xampp\mysql\bin', 'D:\xampp\mysql\bin', 'C:\wamp64\bin\m*\*\bin'
  )
  foreach ($p in $patterns) {
    foreach ($name in 'mariadb.exe', 'mysql.exe') {
      $hit = Get-ChildItem (Join-Path $p $name) -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($hit) { return $hit.FullName }
    }
  }
  throw 'mysql.exe / mariadb.exe not found: run again with  -Client "C:\...\bin\mysql.exe"'
}

function Invoke-Sql([string]$Sql) {
  # SQL goes in on standard input and the password in MYSQL_PWD: neither shows in the process list
  $out = $Sql | & $script:Client "--host=$DbHost" "--port=$Port" "--user=$AdminUser" `
    --batch --skip-column-names $Database
  if ($LASTEXITCODE -ne 0) { throw 'The database refused the command (see the message above)' }
  return $out
}

if (-not $Client) { $Client = Find-Client }
Write-Host "Database client: $Client"
if (-not $AdminUser) { $AdminUser = Read-Host 'Database administrator user (e.g. root)' }

$saved = $env:MYSQL_PWD
try {
  if (-not $NoPassword) {
    $secure = Read-Host "Password of $AdminUser" -AsSecureString
    $env:MYSQL_PWD = (New-Object System.Net.NetworkCredential('', $secure)).Password
  }

  if ($Remove) {
    $hosts = Invoke-Sql "SELECT host FROM mysql.user WHERE user = 'vc_api';"
    if (-not $hosts) { Write-Host 'There is no vc_api user.'; return }
    foreach ($h in $hosts) { Invoke-Sql "DROP USER 'vc_api'@'$h';" | Out-Null }
    Write-Host 'The vc_api user is removed.'
    return
  }

  if (-not (Invoke-Sql "SHOW TABLES LIKE 'api_requests';")) {
    throw "The table api_requests does not exist yet: open the updated app once, then run this again"
  }

  if ($GrantsOnly) {
    $hosts = Invoke-Sql "SELECT host FROM mysql.user WHERE user = 'vc_api';"
    if (-not $hosts) { throw 'There is no vc_api user: run the script without -GrantsOnly' }
    foreach ($h in $hosts) {
      $user = "'vc_api'@'$h'"
      $sql = @(
        $Tables | ForEach-Object { "GRANT SELECT ON ``$Database``.``$_`` TO $user;" }
        "GRANT INSERT ON ``$Database``.``api_requests`` TO $user;"
      ) -join "`n"
      Invoke-Sql $sql | Out-Null
    }
    Write-Host 'Done. The rights of vc_api are updated; its password is unchanged.'
    return
  }

  if (-not $ServerAddress) {
    $ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -match '^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)' } |
      Select-Object -First 1 -ExpandProperty IPAddress
    $typed = Read-Host "Address the laptop uses to reach this server [$ip]"
    $ServerAddress = if ($typed) { $typed } else { $ip }
  }
  if (-not $ClientHost) {
    $parts = $ServerAddress.Split('.')
    $suggest = if ($parts.Count -eq 4) { "$($parts[0]).$($parts[1]).%" } else { '192.168.%' }
    $typed = Read-Host "Network the laptop connects from [$suggest]"
    $ClientHost = if ($typed) { $typed } else { $suggest }
  }
  if ($ClientHost -notmatch '^[0-9A-Za-z.%_\-:]+$') { throw "Not a valid network: $ClientHost" }

  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  # "aA1!" satisfies a password policy, should the server have one
  $password = 'aA1!' + ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x')

  $user = "'vc_api'@'$ClientHost'"
  $sql = @(
    "CREATE USER IF NOT EXISTS $user IDENTIFIED BY '$password';"
    "ALTER USER $user IDENTIFIED BY '$password';"
    $Tables | ForEach-Object { "GRANT SELECT ON ``$Database``.``$_`` TO $user;" }
    "GRANT INSERT ON ``$Database``.``api_requests`` TO $user;"
  ) -join "`n"
  Invoke-Sql $sql | Out-Null

  $config = [ordered]@{
    host = $ServerAddress; port = $Port; user = 'vc_api'; password = $password; database = $Database
  } | ConvertTo-Json
  $file = Join-Path $PSScriptRoot 'api-db-config.json'
  # Without a byte order mark: the API reads it as plain JSON
  [System.IO.File]::WriteAllText($file, $config, (New-Object System.Text.UTF8Encoding($false)))

  Write-Host ''
  Write-Host "Done. User $user created."
  Write-Host "Settings written to $file"
  Write-Host 'Copy that file to the laptop as  vessel-compliance\db\api-db-config.json, then delete it here.'
} finally {
  $env:MYSQL_PWD = $saved
}
