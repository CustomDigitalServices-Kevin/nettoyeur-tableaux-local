"""Writes the expected CSV exports of the `Injection` sheet (assertion A-INJ-2).

Reads scripts/spec-injection.json and applies the export rules of A-INJ-2 and A-INJ-7 for the fr data
locale: UTF-8 with BOM, CRLF, decimal comma, quotes only around a field holding the separator, a double
quote, CR or LF. Text cells are trimmed with the `Blanks` list of reference-m/corps.m (variant "trim") or
left as they are (variant "sans-trim"), then protected: a leading `'` when the text starts like a formula
(A-INJ-2), and a `'` inserted after every `,` or `;` (and an optional `"`) that is followed by a formula
start, unless that piece up to the next `,` or `;` is strictly numeric (A-INJ-7).
Outputs: `;` separator with and without trim, and `,` separator with trim (the file a French Excel
splits on `;`).

Usage: python make-injection-csv.py [--check]
--check compares with expected/csv/ instead of writing.
"""

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "expected" / "csv"
# Starts that trigger a formula (OWASP "CSV Injection"), full-width variants included.
DANGEROUS_STARTS = ("=", "+", "-", "@", "＝", "＋", "－", "＠", "\t", "\r", "\n")
STRICTLY_NUMERIC = re.compile(r"^[+-]?\d[\d .,  ]*$")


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


def risky(piece: str) -> bool:
    return piece.startswith(DANGEROUS_STARTS) and not STRICTLY_NUMERIC.match(piece)


def protect_pieces(text: str) -> str:
    """A-INJ-7: protects each piece that follows `,` or `;` (an Excel using the other list separator
    splits the cell there, quotes or not). Each separator is checked on its own: the piece that a
    `;` reader sees keeps its commas, so `Tarif;+1,2+3` is protected (relecture CE2, 2026-12-14)."""
    starts = set()
    for separator in ",;":
        index = text.find(separator)
        while index >= 0:
            start = index + 2 if text[index + 1 : index + 2] == '"' else index + 1
            nxt = text.find(separator, start)
            if risky(text[start : nxt if nxt >= 0 else len(text)]):
                starts.add(start)
            index = nxt
    for start in sorted(starts, reverse=True):
        text = text[:start] + "'" + text[start:]
    return text


def protect(text: str) -> str:
    head = risky(text)
    text = protect_pieces(text)
    return "'" + text if head else text


def number_text(value: float) -> str:
    text = str(int(value)) if float(value).is_integer() else repr(float(value))
    return text.replace(".", ",")


def field(text: str, separator: str) -> str:
    if any(c in text for c in (separator, '"', "\r", "\n")):
        return '"' + text.replace('"', '""') + '"'
    return text


def cell_text(cell: dict, trim: str | None) -> str:
    if cell["t"] == "n":
        return number_text(cell["v"])
    text = cell["v"].strip(trim) if trim is not None else cell["v"]
    return protect(text)


def build(trim: str | None, separator: str) -> bytes:
    spec = json.loads((HERE / "spec-injection.json").read_text(encoding="utf-8"))
    sheet = next(s for s in spec["sheets"] if s["name"] == "Injection")
    lines = []
    for index, row in enumerate(sheet["rows"]):
        cells = [c["v"] if index == 0 else cell_text(c, trim) for c in row]
        lines.append(separator.join(field(c, separator) for c in cells))
    return ("﻿" + "\r\n".join(lines) + "\r\n").encode("utf-8")


def main() -> int:
    outputs = {
        "injection-trim.csv": build(blanks_from_corps(), ";"),
        "injection-sans-trim.csv": build(None, ";"),
        "injection-trim-virgule.csv": build(blanks_from_corps(), ","),
    }
    failures = 0
    for name, data in outputs.items():
        path = OUT / name
        if "--check" in sys.argv:
            same = path.is_file() and path.read_bytes() == data
            print(f"{name}: {'same' if same else 'DIFFERENT'}")
            failures += 0 if same else 1
        else:
            path.write_bytes(data)
            print(f"{name}: written")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
