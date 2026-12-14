"""Compares the workbooks exported by the tool, as read back by real Excel, with the oracles.

Input: the JSON written by read-xlsx-export.ps1 for files named `<case>.xlsx`, where
`expected/<case>.json` is the oracle. Checks, per workbook: no formula anywhere, no Excel table
(ListObjects.Count = 0, A-OUT-2), 1900 date system, header row = oracle columns, and every data
cell = oracle cell (type, value, number format when the oracle gives one). Number formats of dates are
read in the file itself (Excel returns them translated through COM): a date uses the built-in format 14, a
date with a time the built-in format 22, shown by Excel in the reader's language (ISO/IEC 29500-1
§18.8.30); every other format is a custom one with an id of 164 or more, and no cell uses a reserved
language-dependent id (23 to 36, 50 to 163). `injection.xlsx` (sheet Injection, no oracle) is compared
with scripts/spec-injection.json, text trimmed with the `Blanks` list of corps.m (A-INJ-1).
The workbooks are read next to the JSON file.

Usage: python compare_xlsx_export.py <read-xlsx-export.json>
"""

import json
import re
import sys
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXCEL_EPOCH = datetime(1899, 12, 30)


def serial_of(text: str) -> float:
    # Excel counts the fictitious 1900-02-29 (serial 60): dates before 1900-03-01 are one lower.
    moment = datetime.fromisoformat(text)
    serial = (moment - EXCEL_EPOCH) / timedelta(days=1)
    return serial - 1 if moment < datetime(1900, 3, 1) else serial


ALLOWED_BUILT_IN = set(range(0, 23)) | set(range(37, 50))


def column_index(ref: str) -> int:
    letters = re.match(r"[A-Z]+", ref)
    value = 0
    for char in letters.group(0) if letters else "":
        value = value * 26 + ord(char) - 64
    return value


def format_ids(path: Path) -> tuple[dict[tuple[int, int], int], list[str]]:
    """numFmtId of each cell of the first sheet, and the problems of styles.xml."""
    with zipfile.ZipFile(path) as book:
        styles = book.read("xl/styles.xml").decode("utf-8")
        sheet = book.read("xl/worksheets/sheet1.xml").decode("utf-8")
    problems = []
    for custom in re.findall(r'<numFmt [^>]*numFmtId="(\d+)"', styles):
        if int(custom) < 164:
            problems.append(f"custom number format with reserved id {custom}")
    xfs_block = re.search(r"<cellXfs[^>]*>(.*?)</cellXfs>", styles, re.S)
    xfs = [int(m) for m in re.findall(r'<xf [^>]*?numFmtId="(\d+)"', xfs_block.group(1))] if xfs_block else []
    ids: dict[tuple[int, int], int] = {}
    for ref, style in re.findall(r'<c r="([A-Z]+\d+)"(?: [^>]*?)? s="(\d+)"', sheet):
        row = int(re.sub(r"[A-Z]+", "", ref))
        fmt = xfs[int(style)] if int(style) < len(xfs) else 0
        ids[(row, column_index(ref))] = fmt
        if fmt not in ALLOWED_BUILT_IN and fmt < 164:
            problems.append(f"cell {ref} uses reserved format id {fmt}")
    return ids, problems


def cell_problem(expected: dict | None, actual: dict, fmt: int) -> str | None:
    if expected is None or expected.get("t") is None:
        return None if actual["type"] == "empty" else f"expected empty, got {actual}"
    kind, value = expected["t"], expected["v"]
    if kind in ("s", "e"):
        ok = actual["type"] == "String" and actual["v"] == value
    elif kind == "b":
        ok = actual["type"] == "Boolean" and actual["v"] == str(value)
    elif kind == "n":
        ok = (
            actual["type"] == "Double" and abs(float(actual["v"]) - float(value)) < 1e-9
        )
    elif kind == "d":
        ok = (
            actual["type"] == "Double"
            and abs(float(actual["v"]) - serial_of(value)) < 1e-6
        )
    else:
        return f"unknown oracle type {kind}"
    if ok and kind == "d":
        wanted_id = 22 if "T" in value else 14
        if fmt != wanted_id:
            return f"date format id {fmt} instead of {wanted_id}"
    elif ok and expected.get("z") and actual["z"] != expected["z"]:
        # Excel fr reports a custom date code in its local spelling: measured on 2026-12-14,
        # numFmtId 165 "dd/mm/yyyy" in styles.xml is read back as "jj/mm/aaaa". Only a custom
        # id (164 or more) may differ this way.
        local = expected["z"].replace("d", "j").replace("y", "a")
        if not (fmt >= 164 and actual["z"] == local):
            return f"format {actual['z']!r} instead of {expected['z']!r}"
    return None if ok else f"expected {expected}, got {actual}"


def blanks_from_corps() -> str:
    corps = (ROOT / "reference-m" / "corps.m").read_text(encoding="utf-8")
    match = re.search(r"Blanks = \{(.*?)\}", corps)
    if match is None:
        raise SystemExit("Blanks list not found in corps.m")
    chars = []
    for item in re.findall(r'"(.*?)"', match.group(1)):
        code = re.fullmatch(r"#\(([0-9A-F]{4})\)", item)
        chars.append(chr(int(code.group(1), 16)) if code else item)
    return "".join(chars)


def injection_oracle() -> dict:
    spec = json.loads((ROOT / "scripts" / "spec-injection.json").read_text(encoding="utf-8"))
    rows = next(s for s in spec["sheets"] if s["name"] == "Injection")["rows"]
    blanks = blanks_from_corps()

    def cell(c: dict) -> dict:
        return {"t": "n", "v": c["v"]} if c["t"] == "n" else {"t": "s", "v": c["v"].strip(blanks)}

    return {
        "dataLocale": "fr-FR",
        "output": {
            "columns": [c["v"] for c in rows[0]],
            "rows": [{"cells": [cell(c) for c in r]} for r in rows[1:]],
        },
    }


def load_oracle(file: str) -> dict | None:
    if file == "injection.xlsx":
        return injection_oracle()
    path = ROOT / "expected" / f"{file.removesuffix('.xlsx')}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None


def workbook_problems(book: dict, folder: Path) -> list[str]:
    oracle = load_oracle(book["file"])
    if oracle is None:
        return []
    output = oracle["output"]
    ids, problems = format_ids(folder / book["file"])
    if book["formulas"]:
        problems.append(f"{book['formulas']} formula(s)")
    if book["tables"]:
        problems.append(f"{book['tables']} Excel table(s)")
    if book["date1904"]:
        problems.append("1904 date system")
    header = [c["v"] for c in book["rows"][0]] if book["rows"] else []
    if header != output["columns"]:
        problems.append(f"header {header} instead of {output['columns']}")
    data = book["rows"][1:]
    if len(data) != len(output["rows"]):
        problems.append(f"{len(data)} data rows instead of {len(output['rows'])}")
    for index, (row, expected) in enumerate(zip(data, output["rows"]), start=2):
        for col, (actual, cell) in enumerate(zip(row, expected["cells"]), start=1):
            problem = cell_problem(cell, actual, ids.get((index, col), 0))
            if problem:
                problems.append(f"row {index} col {col}: {problem}")
    return problems


def main() -> int:
    report = Path(sys.argv[1])
    books = json.loads(report.read_text(encoding="utf-8-sig"))
    failures = 0
    for book in books:
        problems = workbook_problems(book, report.parent)
        oracle = load_oracle(book["file"]) is not None
        status = "NO ORACLE" if not oracle else ("OK" if not problems else "DIFFERENT")
        print(
            f"{book['file']}: {status} (sheets {book['sheets']}, tables {book['tables']}, formulas {book['formulas']})"
        )
        for problem in problems[:10]:
            print(f"  {problem}")
        failures += 1 if problems else 0
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
