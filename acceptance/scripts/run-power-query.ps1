# Runs an M query in the real Power Query engine of the installed Excel (COM) and writes the
# resulting rows (Value2, Text, NumberFormat) and Table.Schema as JSON.
# Usage: powershell -File run-power-query.ps1 <query.m> <out.json> [<fixtures folder>]
# Windows + desktop Excel 365 only (not CI): part of the local publication gate.
$ErrorActionPreference = 'Stop'
$m = Get-Content -Raw -Encoding UTF8 $args[0]
# Scripts in the repository read C:\Dossier\<file> (French) or C:\Folder\<file> (English): the bench points
# them at the fixtures folder.
if ($args.Count -ge 3) {
  $folder = [System.IO.Path]::GetFullPath(($args[2] -replace '/', '\')).TrimEnd('\') + '\'
  $m = $m.Replace('"C:\Dossier\', '"' + $folder).Replace('"C:\Folder\', '"' + $folder)
}
$outJson = [System.IO.Path]::GetFullPath(($args[1] -replace '/', '\'))
$schemaM = "let s = Table.Schema(q) in Table.SelectColumns(s, {""Name"", ""Position"", ""TypeName""})"
# Each cell of the result is labelled with its M type (t:, n:, d:, dt:, tm:, b:, null, e:) so that
# the comparison checks types, not only what Excel displays. Errors are caught per field.
$labelM = @"
let
    t = q,
    cols = Table.ColumnNames(t),
    Label = (row, c) => let x = try Record.Field(row, c) in
        if x[HasError] then "e:" & x[Error][Message]
        else let v = x[Value] in
            if v = null then "null"
            else if v is text then "t:" & v
            else if v is number then "n:" & Number.ToText(v, "R", "en-US")
            else if v is date then "d:" & Date.ToText(v, "yyyy-MM-dd")
            else if v is datetime then "dt:" & DateTime.ToText(v, "yyyy-MM-dd HH:mm:ss")
            else if v is time then "tm:" & Time.ToText(v, "HH:mm:ss")
            else if v is logical then "b:" & Logical.ToText(v)
            else "other",
    rows = Table.TransformRows(t, (row) => List.Transform(cols, (c) => Label(row, c)))
in
    #table(List.Transform(List.Positions(cols), (i) => "c" & Text.From(i)), {List.Transform(cols, (c) => "h:" & c)} & rows)
"@
$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false; $xl.DisplayAlerts = $false
$result = @{}
try {
  $wb = $xl.Workbooks.Add()
  [void]$wb.Queries.Add("q", $m)
  [void]$wb.Queries.Add("schema", $schemaM)
  [void]$wb.Queries.Add("labeled", $labelM)
  foreach ($name in @("labeled","schema")) {
    $ws = $wb.Worksheets.Add()
    $ws.Name = "out_$name"
    $lo = $ws.ListObjects.Add(0, "OLEDB;Provider=Microsoft.Mashup.OleDb.1;Data Source=`$Workbook`$;Location=$name;Extended Properties=`"`"", [Type]::Missing, 1, $ws.Range("A1"))
    $lo.QueryTable.CommandType = 2
    $lo.QueryTable.CommandText = "SELECT * FROM [$name]"
    $lo.QueryTable.Refresh($false) | Out-Null
    $rng = $lo.Range
    $rows = @()
    for ($r = 1; $r -le $rng.Rows.Count; $r++) {
      $row = @()
      for ($c = 1; $c -le $rng.Columns.Count; $c++) {
        $cell = $rng.Cells.Item($r, $c)
        $row += ,@{ v = $cell.Value2; t = $cell.Text; nf = $cell.NumberFormat }
      }
      $rows += ,$row
    }
    $result[$name] = $rows
  }
  $wb.Close($false)
} catch {
  $result["error"] = $_.Exception.Message
} finally {
  $xl.Quit()
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}
$result | ConvertTo-Json -Depth 6 | Out-File -Encoding UTF8 $outJson
"DONE"
