# Writes the CRM CSV fixtures the way a French Excel user does: File > Save As on export-crm-fictif.xlsx,
# "CSV UTF-8 (délimité par des virgules)" (xlCSVUTF8 = 62) and "CSV (séparateur : point-virgule)"
# (xlCSV = 6 with Local = true, Windows-1252, ';' from the French list separator).
# Usage: powershell -File make-csv.ps1 [<out folder>]   (default: ../fixtures)
# Windows + desktop Excel 365 with French regional settings (list separator ';').
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'fixtures\export-crm-fictif.xlsx'
$out = if ($args.Count -ge 1) { [System.IO.Path]::GetFullPath(($args[0] -replace '/', '\')) } else { Join-Path $root 'fixtures' }
[void][System.IO.Directory]::CreateDirectory($out)
$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false; $xl.DisplayAlerts = $false
try {
  foreach ($target in @(@{ name = 'export-crm-fictif-utf8.csv'; format = 62 }, @{ name = 'export-crm-fictif-ansi.csv'; format = 6 })) {
    $wb = $xl.Workbooks.Open($src, 0, $true)
    $wb.SaveAs((Join-Path $out $target.name), $target.format, [Type]::Missing, [Type]::Missing, [Type]::Missing, [Type]::Missing, 1, [Type]::Missing, [Type]::Missing, [Type]::Missing, [Type]::Missing, $true)
    $wb.Close($false)
    Write-Output ("written " + $target.name)
  }
} finally {
  $xl.Quit()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}
