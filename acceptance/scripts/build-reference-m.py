"""Build the reference Power Query scripts from reference-m/decisions/*.json, reference-m/messages.json
and reference-m/corps.m.

Each reference script = a header in the interface language, `FilePath`, a `Decisions` record serialized
from the JSON file, a `Messages` record in the interface language, then the shared body (corps.m). The
tool's M generator must produce the same text for the same decisions and language. The file path is
always <folder><fixture> with folder C:\\Dossier\\ (fr) or C:\\Folder\\ (en): run-power-query.ps1 points
it at the fixtures folder, so no local path is ever written in the repository.

Decisions JSON values: null, booleans, numbers, text, lists, records; {"$date": "YYYY-MM-DD"} and
{"$datetime": "YYYY-MM-DDTHH:MM:SS"} for typed header cells.
Message templates: the markers {0}, {1}... become the text parameters of an M function; a template
without marker stays a text value.

Usage: python build-reference-m.py            (writes reference-m/<case>.m for every decisions file)
       python build-reference-m.py --check    (exit 1 if a written .m differs from what would be built)
"""

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DECISIONS = ROOT / "reference-m" / "decisions"
BODY = ROOT / "reference-m" / "corps.m"
MESSAGES = ROOT / "reference-m" / "messages.json"
MARKER = re.compile(r"\{(\d)\}")


def m_text(value: str) -> str:
    """M text literal: quotes doubled, '#(' written '#(#)(', control characters as #(XXXX)."""
    out = []
    for i, ch in enumerate(value):
        code = ord(ch)
        if ch == '"':
            out.append('""')
        elif ch == "#" and value[i + 1 : i + 2] == "(":
            out.append("#(#)")
        elif (
            code < 0x20
            or code == 0x7F
            or 0x80 <= code <= 0x9F
            or code in (0x2028, 0x2029)
        ):
            out.append(f"#({code:04X})")
        else:
            out.append(ch)
    return '"' + "".join(out) + '"'


def m_typed(value: dict) -> str:
    patterns = {
        "$date": (r"(\d{4})-(\d{2})-(\d{2})", "#date"),
        "$datetime": (r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})", "#datetime"),
    }
    if len(value) != 1 or next(iter(value)) not in patterns:
        raise ValueError(f"unknown typed value {value!r}")
    key, text = next(iter(value.items()))
    pattern, function = patterns[key]
    match = re.fullmatch(pattern, text)
    if match is None:
        raise ValueError(f"malformed {key} value {text!r}")
    return f"{function}(" + ", ".join(str(int(x)) for x in match.groups()) + ")"


def m_value(value, indent: int) -> str:
    pad = " " * indent
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("non-finite number in decisions")
        return repr(value)
    if isinstance(value, str):
        return m_text(value)
    if isinstance(value, list):
        return "{" + ", ".join(m_value(v, indent) for v in value) + "}"
    if isinstance(value, dict):
        if any(k.startswith("$") for k in value):
            return m_typed(value)
        fields = []
        for key, v in value.items():
            if not key.isidentifier() or not key.isascii():
                raise ValueError(f"field name {key!r} must be a plain ASCII identifier")
            fields.append(f"{key} = {m_value(v, indent + 4)}")
        if indent == 4:
            inner = (",\n" + pad + "    ").join(fields)
            return "[\n" + pad + "    " + inner + "\n" + pad + "]"
        return "[" + ", ".join(fields) + "]"
    raise TypeError(f"unsupported value {value!r}")


def m_message(template: str) -> str:
    """'Sheet {0} not found' -> (p0 as text) as text => "Sheet " & p0 & " not found"."""
    count = len({int(n) for n in MARKER.findall(template)})
    if count == 0:
        return m_text(template)
    pieces = []
    for i, chunk in enumerate(MARKER.split(template)):
        if i % 2:
            pieces.append(f"p{chunk}")
        elif chunk:
            pieces.append(m_text(chunk))
    params = ", ".join(f"p{n} as text" for n in range(count))
    return f"({params}) as text => " + " & ".join(pieces)


def build(case: dict) -> str:
    language = json.loads(MESSAGES.read_text(encoding="utf-8"))[
        case.get("language", "fr")
    ]
    header = "".join(
        "    // " + line.replace("{fixture}", case["fixture"]) + "\n"
        for line in language["header"]
    )
    messages = ",\n        ".join(
        f"{key} = {m_message(text)}" for key, text in language["messages"].items()
    )
    return (
        "let\n"
        + header
        + f"    FilePath = {m_text(language['folder'] + case['fixture'])},\n"
        + f"    Decisions = {m_value(case['decisions'], 4)},\n"
        + f"    // {language['bodyLine']}\n"
        + f"    Messages = [\n        {messages}\n    ],\n"
        + BODY.read_text(encoding="utf-8")
    )


def main() -> int:
    check = "--check" in sys.argv
    stale = []
    for path in sorted(DECISIONS.glob("*.json")):
        case = json.loads(path.read_text(encoding="utf-8"))
        target = ROOT / "reference-m" / (path.stem + ".m")
        text = build(case)
        if check:
            if not target.exists() or target.read_text(encoding="utf-8") != text:
                stale.append(target.name)
        else:
            target.write_text(text, encoding="utf-8", newline="\n")
            print("written", target.name)
    if stale:
        print("stale:", ", ".join(stale))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
