# Reads exported workbooks in real Excel (COM) and dumps, per workbook: sheet names, ListObjects
# count, formula count, and every cell of the first sheet (Value2, NumberFormat, type).
# Usage: powershell -File read-xlsx-export.ps1 <out.json> <file.xlsx> [<file.xlsx> ...]
$ErrorActionPreference = "Stop"
$outPath = [System.IO.Path]::GetFullPath(($args[0] -replace "/", "\"))
$files = $args[1..($args.Count - 1)] | ForEach-Object { [System.IO.Path]::GetFullPath(($_ -replace "/", "\")) }
$m = [Type]::Missing
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
$report = @()
try {
    foreach ($f in $files) {
        $wb = $excel.Workbooks.Open($f, $m, $true)
        $sheets = @()
        $formulas = 0
        $tables = 0
        foreach ($ws in $wb.Worksheets) {
            $sheets += [string]$ws.Name
            $tables += $ws.ListObjects.Count
            foreach ($c in $ws.UsedRange.Cells) { if ($c.HasFormula) { $formulas++ } }
        }
        $data = $wb.Worksheets.Item(1)
        $used = $data.UsedRange
        $rows = @()
        for ($r = 1; $r -le $used.Rows.Count; $r++) {
            $row = @()
            for ($c = 1; $c -le $used.Columns.Count; $c++) {
                $cell = $data.Cells.Item($used.Row + $r - 1, $used.Column + $c - 1)
                $v = $cell.Value2
                $row += [ordered]@{
                    v    = $(if ($null -eq $v) { $null } elseif ($v -is [double]) { $v.ToString("R", [System.Globalization.CultureInfo]::InvariantCulture) } else { [string]$v })
                    type = $(if ($null -eq $v) { "empty" } else { $v.GetType().Name })
                    z    = [string]$cell.NumberFormat
                }
            }
            $rows += , $row
        }
        $report += [ordered]@{
            file     = [System.IO.Path]::GetFileName($f)
            sheets   = $sheets
            tables   = $tables
            formulas = $formulas
            date1904 = [bool]$wb.Date1904
            rows     = $rows
        }
        $wb.Close($false)
    }
}
finally {
    $excel.Workbooks.Close()
    $excel.Quit()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
}
$json = ConvertTo-Json -InputObject $report -Depth 8
[System.IO.File]::WriteAllText($outPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "OK $outPath"
