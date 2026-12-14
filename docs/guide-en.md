# Clean an export before importing it

[Français](guide-fr.md) · [Installation](../README.md)

## 1. Open a copy

Wait for the offline ready status. Drop the file or browse for it with the keyboard. Try the fictional
example to explore the tool without using personal data. The open page can work offline, and the file
stays in your browser. Cancel stops processing and resets the session. Only your language preference
is saved.

Use XLSX, CSV or delimited TXT. Save older or password-protected workbooks as an unprotected XLSX copy.
If you exceed a displayed limit, split the source into smaller files and keep the headers.

## 2. Check the source

- Select a sheet. A merged range carries its value in the first cell.
- Verify the header row in the preview. Earlier rows are ignored. With no header, the tool uses
  `Column1`, `Column2` and so on. Duplicate names receive a suffix.
- Check the data locale. In US English, `1,250.50` is one thousand two hundred fifty and a half.
  Changing the interface language leaves this locale unchanged.
- For CSV or TXT, confirm encoding and delimiter. If Windows-1252 is suggested, inspect accented
  letters and `?` characters. A lost character cannot be recovered. Extra fields stay visible.
  Check irregular rows before enabling conversions. If an unquoted comma shifted fields,
  correct the source file and reopen it.

## 3. Select rules

Keep code protection on to preserve the zeros in `01000`. A header keyword alone triggers a suggestion.
Use the text lock to treat a column of integers as identifiers. The tool cannot recover digits already
rounded by Excel beyond 15 significant digits.

Optionally collapse internal spaces, replace line breaks and standardize headers. Duplicate detection
runs after text and code cleanup and before conversions. Removing duplicates keeps the first occurrence.

For the English example, enable number and date conversion. Choose month first to interpret
`03/04/2025` as March 4. One invalid value blocks conversion of its entire column. Two-digit years
stay as text.

## 4. Compare the results

Page through the before and after views. Counts describe each step, including changes to rows
removed later. Review highlighted cells, hidden rows and likely totals. Hidden rows and probable
totals stay in the data unless another rule removes them.

## 5. Pick a download

### Prefer XLSX

The Data sheet contains values, including cached formula results. Other sheets,
original styling and formulas are omitted. Confirm before exporting missing formula results as
blank cells. Cells over 32,767 characters block XLSX export. The optional Log reports omitted
entries if it exceeds 1,048,576 rows. For Power Apps, open the workbook in Excel and create
a table with Ctrl+T.

If the workbook declares a smaller range than its populated cells, the preview shows both ranges
and the number of excluded cells. Save the file again in Excel and check the range before import.
Text close to 32,767 characters may also exceed the limit after XLSX escaping. The message shows
addresses in the original file.

### CSV

The file uses UTF-8 with a BOM. CSV carries no data types. Excel may interpret `+33612345678`
as a number. Keep formula protection enabled to prefix risky text with an apostrophe. In the French
Excel 365 measurement, the apostrophe was visible and saving again in ANSI changed `＝` to `?`.
Resaving CSV in Excel can lose characters. OWASP considers prefix protection unreliable after resaving.
Prefer XLSX, where text stays literal and never becomes a formula.

Protection also checks text after a comma or semicolon inside a cell, regardless of the chosen
delimiter. The app lists protected cells before download and in the XLSX log.

### Power Query M

Create a blank query, paste the script into the advanced editor and replace
`FilePath` with the original file path. The script checks structure and conversions on each refresh.
If it stops, review the reported cause and regenerate it when the structure changes. Power Query reads
serial 60 as March 1, 1900, assigns times to December 31, 1899 and cannot reproduce mixed code widths.
Compare those values with the XLSX before importing.

### Check each new export before refreshing Power Query

The M script compares the original header values. For a nonzero numeric header with an absolute
value below 0.0001 or at least 10^21, Power Query may spell the column name differently. Use text
headers when the exact name matters. Without a header row, only XLSX and CSV exports are available
because the script could not detect reordered columns.

The cleaner keeps a column as text if converting an amount would change its decimal value.
The M script reuses the initial file's decisions. If a new high-precision amount appears next month
in a column already selected for conversion, `Number.From` may round it without warning.
Run the new file through the cleaner before refreshing to check those amounts.
