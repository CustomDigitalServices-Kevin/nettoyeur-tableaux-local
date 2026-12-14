# Opens each exported CSV in real Excel (COM, Local = true), records the Texte and Montant columns,
# then saves the workbook as CSV through Excel, reopens it and records the cells again (OWASP warns
# that the quote prefix does not survive a save and reopen).
# Usage: powershell -File check-csv-injection.ps1 <out.json> <file.csv> [<file.csv> ...]
$ErrorActionPreference = "Stop"
$outPath = [System.IO.Path]::GetFullPath(($args[0] -replace "/", "\"))
$files = $args[1..($args.Count - 1)] | ForEach-Object { [System.IO.Path]::GetFullPath(($_ -replace "/", "\")) }
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("csv-injection-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null
$m = [Type]::Missing
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false

function Read-Cells($path) {
    # Workbooks.Open: argument 14 is Local.
    $wb = $excel.Workbooks.Open($path, $m, $true, $m, $m, $m, $m, $m, $m, $m, $m, $m, $false, $true)
    $ws = $wb.Worksheets.Item(1)
    $rows = $ws.UsedRange.Rows.Count
    $cells = @()
    for ($r = 2; $r -le $rows; $r++) {
        $c = $ws.Cells.Item($r, 2)
        $amount = $ws.Cells.Item($r, 3)
        $cells += [ordered]@{
            ref        = [string]$ws.Cells.Item($r, 1).Value2
            hasFormula = [bool]$c.HasFormula
            formula    = [string]$c.Formula
            value      = [string]$c.Value2
            prefix     = [string]$c.PrefixCharacter
            amount     = [string]$amount.Value2
            amountType = $(if ($null -eq $amount.Value2) { "empty" } else { $amount.Value2.GetType().Name })
        }
    }
    return @{ workbook = $wb; cells = $cells; rows = $rows }
}

$report = [ordered]@{ listSeparator = $excel.International(5); files = @() }
try {
    foreach ($f in $files) {
        $first = Read-Cells $f
        $resaved = Join-Path $tmp ([System.IO.Path]::GetFileName($f))
        # xlCSV = 6, Local = true (argument 12 of SaveAs).
        $first.workbook.SaveAs($resaved, 6, $m, $m, $m, $m, $m, $m, $m, $m, $m, $true)
        $first.workbook.Close($false)
        $second = Read-Cells $resaved
        $second.workbook.Close($false)
        $report.files += [ordered]@{
            file          = [System.IO.Path]::GetFileName($f)
            opened        = $first.cells
            afterResave   = $second.cells
            formulasOpen  = @($first.cells | Where-Object { $_.hasFormula }).Count
            formulasAfter = @($second.cells | Where-Object { $_.hasFormula }).Count
        }
    }
}
finally {
    $excel.Workbooks.Close()
    $excel.Quit()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
    Remove-Item -Recurse -Force $tmp
}
$json = $report | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($outPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "OK $outPath"
