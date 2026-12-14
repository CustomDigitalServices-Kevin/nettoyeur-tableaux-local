# Builds an .xlsx fixture with the real Excel (COM) from a JSON spec.
# Usage: powershell -File build-xlsx.ps1 <spec.json> <out.xlsx>
# Spec: { sheets: [ { name, start_row, rows: [[cell|null,...]], merges: ["A1:C1"], hidden_rows: [n], col_widths: {"A": 20} } ],
#         date1904: bool, password: string|null }
# Cell: {t:"s", v:"text"} | {t:"n", v:1.5, z:"00000"} | {t:"f", v:"=A1*2", z:"0"} | {t:"b", v:true}
$ErrorActionPreference = 'Stop'
$spec = Get-Content -Raw -Encoding UTF8 $args[0] | ConvertFrom-Json
$out = [System.IO.Path]::GetFullPath(($args[1] -replace "/", "\"))
# A French Excel refuses some English date codes through NumberFormat (COMException, measured
# 2026-12-14): fall back to the local code (d -> j, y -> a), which is the same format.
function Set-Format($range, [string]$code) {
  try { $range.NumberFormat = $code }
  catch { $range.NumberFormatLocal = ($code -replace 'd', 'j' -replace 'y', 'a') }
}
$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false; $xl.DisplayAlerts = $false
try {
  $wb = $xl.Workbooks.Add()
  if ($spec.date1904) { $wb.Date1904 = $true }
  while ($wb.Worksheets.Count -lt $spec.sheets.Count) { [void]$wb.Worksheets.Add([Type]::Missing, $wb.Worksheets.Item($wb.Worksheets.Count)) }
  for ($s = 0; $s -lt $spec.sheets.Count; $s++) {
    $sh = $spec.sheets[$s]; $ws = $wb.Worksheets.Item($s + 1); $ws.Name = $sh.name
    $r = if ($sh.start_row) { [int]$sh.start_row } else { 1 }
    foreach ($row in $sh.rows) {
      if ($null -ne $row) {
        for ($c = 0; $c -lt $row.Count; $c++) {
          $cell = $row[$c]; if ($null -eq $cell) { continue }
          $rg = $ws.Cells.Item($r, $c + 1)
          switch ($cell.t) {
            's' { if ($cell.z -ne 'General') { $rg.NumberFormat = '@' }; $rg.Value2 = [string]$cell.v }  # z = 'General' keeps Excel's default format
            'n' { if ($cell.z) { Set-Format $rg ([string]$cell.z) }; $rg.Value2 = [double]$cell.v }
            'f' { if ($cell.z) { Set-Format $rg ([string]$cell.z) }; $rg.Formula = [string]$cell.v }
            'b' { $rg.Value2 = [bool]$cell.v }
          }
        }
      }
      $r++
    }
    foreach ($m in @($sh.merges)) { if ($m) { [void]$ws.Range($m).Merge() } }
    foreach ($h in @($sh.hidden_rows)) { if ($h) { $ws.Rows.Item([int]$h).Hidden = $true } }
  }
  if ($spec.password) { $wb.SaveAs($out, 51, [string]$spec.password) } else { $wb.SaveAs($out, 51) }
  $wb.Close($false)
} finally {
  $xl.Quit()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}
"OK $out"
