"""Static checks of the acceptance material (no Excel needed, runs in CI).

- every oracle in expected/ follows the oracle schema and uses only the flags of expected/flags.json;
- every reference case (reference-m/decisions) matches its oracle: output columns = ColumnNames minus
  EmptyColumns, declared types = what the oracle cells imply (Power Query view, overrides applied);
- every override of an oracle is backed by an mNotEquivalent flag with the same column and reason;
- every variant points at an existing case, fixture and expected table;
- fixtures/SHA256SUMS and expected/csv/SHA256SUMS list every file of their folder with its current hash.

Usage: python check-oracles.py              exit 1 and list the problems if any
       python check-oracles.py --self-test  prove that broken oracles are refused
"""

import copy
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from compare_power_query import declared_type, power_query_view  # noqa: E402

RULES = {
    "trimEdges",
    "removeEmptyRows",
    "removeEmptyColumns",
    "protectCodes",
    "removeDuplicates",
    "harmonizeHeaders",
    "collapseInnerSpaces",
    "replaceInnerLineBreaks",
    "convertNumbers",
    "convertDates",
}
CHOICES = {"dateOrder", "numberColumns", "irregularRowsConfirmed"}
ORDERS = {"DMY", "MDY", "YMD"}
KINDS = {
    "text",
    "code",
    "number",
    "numberText",
    "dateText",
    "incoherent",
    "empty",
    "boolean",
    "date",
    "dateTime",
    "time",
}
COUNTERS = {
    "emptyRowsRemoved",
    "emptyColumnsRemoved",
    "cellsTrimmed",
    "codesRecomposed",
    "duplicatesFound",
    "duplicatesRemoved",
    "duplicatesCreatedByCleaning",
    "headersRenamed",
    "cellsCollapsed",
    "lineBreaksReplaced",
    "numbersConverted",
    "datesConverted",
}
REQUIRED = {
    "fixture",
    "headerRow",
    "dataLocale",
    "rules",
    "choices",
    "profileRows",
    "profile",
    "output",
    "removedRows",
    "counters",
    "flags",
    "mustMatchPowerQuery",
}
OPTIONAL = {"sheet", "encoding", "separator", "powerQueryOverrides"}
OVERRIDE_REASONS = {"codeWidths", "fictitiousDate", "timeOfDay", "fractionalTimeText"}
DECISION_KEYS = [
    "Source",
    "Sheet",
    "Delimiter",
    "Encoding",
    "FieldCount",
    "RowsBeforeHeader",
    "OriginalHeader",
    "ColumnNames",
    "TrimEdges",
    "ReplaceLineBreaks",
    "CollapseSpaces",
    "Codes",
    "RemoveEmptyRows",
    "EmptyColumns",
    "RemoveDuplicates",
    "Culture",
    "Numbers",
    "Dates",
    "Types",
]
M_TYPES = {
    "text": "Text.Type",
    "number": "Number.Type",
    "date": "Date.Type",
    "datetime": "DateTime.Type",
    "logical": "Logical.Type",
}
DATE = re.compile(r"\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$")


def cell_problems(cell, where):
    if cell is None:
        return []
    t, v = cell.get("t"), cell.get("v")
    ok = {
        "s": isinstance(v, str),
        "n": isinstance(v, (int, float)) and not isinstance(v, bool),
        "d": isinstance(v, str) and bool(DATE.match(v)),
        "b": isinstance(v, bool),
    }.get(t)
    extra = set(cell) - {"t", "v", "z"}
    return [] if ok and not extra else [f"{where}: bad cell {cell!r}"]


def output_problems(name, output):
    problems = []
    columns = output.get("columns")
    if (
        not isinstance(columns, list)
        or len(set(columns)) != len(columns)
        or not all(isinstance(c, str) for c in columns)
    ):
        return [f"{name}: output.columns must be unique texts"]
    previous = 0
    for row in output.get("rows", []):
        where = f"{name} row {row.get('sourceRow')}"
        if not isinstance(row.get("sourceRow"), int) or row["sourceRow"] <= previous:
            problems.append(f"{where}: sourceRow must be an increasing integer")
        previous = (
            row.get("sourceRow") if isinstance(row.get("sourceRow"), int) else previous
        )
        if len(row.get("cells", [])) != len(columns):
            problems.append(
                f"{where}: {len(row.get('cells', []))} cells for {len(columns)} columns"
            )
        for cell in row.get("cells", []):
            problems += cell_problems(cell, where)
    return problems


def oracle_problems(name, exp, flag_names):
    problems = []
    keys = set(exp)
    if REQUIRED - keys:
        problems.append(f"{name}: missing {sorted(REQUIRED - keys)}")
    if keys - REQUIRED - OPTIONAL:
        problems.append(f"{name}: unknown keys {sorted(keys - REQUIRED - OPTIONAL)}")
    if set(exp.get("rules", {})) != RULES or not all(
        isinstance(v, bool) for v in exp.get("rules", {}).values()
    ):
        problems.append(f"{name}: rules must be the 10 rules, as booleans")
    choices = exp.get("choices", {})
    if set(choices) - CHOICES:
        problems.append(f"{name}: unknown choices {sorted(set(choices) - CHOICES)}")
    if set(choices.get("dateOrder", {}).values()) - ORDERS:
        problems.append(f"{name}: date order outside {sorted(ORDERS)}")
    if exp.get("dataLocale") not in ("fr-FR", "en-US"):
        problems.append(f"{name}: dataLocale must be fr-FR or en-US")
    profile = exp.get("profile", {})
    for column, entry in profile.items():
        if entry.get("kind") not in KINDS:
            problems.append(
                f"{name}: profile of {column!r} has kind {entry.get('kind')!r}"
            )
    problems += output_problems(name, exp.get("output", {}))
    columns = exp.get("output", {}).get("columns", [])
    for column in columns:
        if column not in profile:
            problems.append(f"{name}: output column {column!r} has no profile")
    for removed in exp.get("removedRows", []):
        if removed.get("reason") not in ("emptyRow", "duplicate") or (
            removed.get("reason") == "duplicate"
        ) != ("duplicateOf" in removed):
            problems.append(f"{name}: bad removed row {removed!r}")
    counters = exp.get("counters", {})
    if set(counters) - COUNTERS or not all(
        isinstance(v, int) and v >= 0 for v in counters.values()
    ):
        problems.append(
            f"{name}: counters outside the list or negative: {sorted(set(counters) - COUNTERS)}"
        )
    for flag in exp.get("flags", []):
        if flag.get("flag") not in flag_names:
            problems.append(f"{name}: flag {flag.get('flag')!r} is not in flags.json")
        if "column" not in flag or (
            flag["column"] is not None and flag["column"] not in profile
        ):
            problems.append(
                f"{name}: flag {flag.get('flag')!r} names an unknown column {flag.get('column')!r}"
            )
    backed = {
        (f.get("column"), f.get("reason"))
        for f in exp.get("flags", [])
        if f.get("flag") == "mNotEquivalent"
    }
    rows = {r.get("sourceRow") for r in exp.get("output", {}).get("rows", [])}
    for o in exp.get("powerQueryOverrides", []):
        if (
            o.get("reason") not in OVERRIDE_REASONS
            or o.get("column") not in columns
            or o.get("sourceRow") not in rows
        ):
            problems.append(f"{name}: bad override {o!r}")
        elif (o["column"], o["reason"]) not in backed:
            problems.append(
                f"{name}: override of {o['column']!r} ({o['reason']}) without its mNotEquivalent flag"
            )
        problems += cell_problems(o.get("m"), f"{name} override")
    return problems


def case_problems(name, case, exp):
    problems = []
    if case.get("language") not in ("fr", "en"):
        problems.append(f"{name}: language must be fr or en")
    if not (ROOT / "fixtures" / case.get("fixture", "?")).is_file():
        problems.append(f"{name}: fixture {case.get('fixture')!r} not found")
    d = case.get("decisions", {})
    keys = DECISION_KEYS.copy()
    if "ColumnFormats" in d:
        keys.append("ColumnFormats")
    if d["RemoveDuplicates"] and d.get("AmbiguousDuplicates") is True:
        keys.append("AmbiguousDuplicates")
    if list(d) != keys:
        return problems + [f"{name}: decision keys must be, in order, {keys}"]
    names = d["ColumnNames"]
    if len(set(names)) != len(names) or len(names) != len(d["OriginalHeader"]):
        problems.append(
            f"{name}: ColumnNames must be unique and as long as OriginalHeader"
        )
    kept = [n for n in names if n not in d["EmptyColumns"]]
    if exp["output"]["columns"] != kept:
        problems.append(
            f"{name}: oracle columns {exp['output']['columns']} != ColumnNames minus EmptyColumns {kept}"
        )
    for group in ("Codes", "Numbers", "Dates", "Types"):
        for entry in d[group]:
            if entry["Column"] not in kept:
                problems.append(
                    f"{name}: {group} names a column that is not in the output: {entry['Column']!r}"
                )
    if any(len(r["cells"]) != len(kept) for r in exp["output"]["rows"]):
        return problems
    declared = {t["Column"]: M_TYPES.get(t["Type"], "?") for t in d["Types"]}
    view = power_query_view(exp)
    for j, column in enumerate(kept):
        implied = declared_type([r["cells"][j] for r in view["output"]["rows"]])
        if declared.get(column, "Any.Type") != implied:
            problems.append(
                f"{name}: Types gives {declared.get(column, 'Any.Type')} to {column!r}, the oracle cells imply {implied}"
            )
    return problems


def sums_problems():
    return folder_sums_problems(ROOT / "fixtures") + folder_sums_problems(
        ROOT / "expected" / "csv"
    )


def folder_sums_problems(folder):
    name = f"{folder.relative_to(ROOT).as_posix()}/SHA256SUMS"
    listed = {}
    for line in (folder / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, _, file = line.partition("  ")
        listed[file] = digest
    actual = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in folder.iterdir()
        if p.is_file() and p.name not in ("README.md", "SHA256SUMS")
    }
    problems = [
        f"{name}: {f} not listed" for f in sorted(set(actual) - set(listed))
    ]
    problems += [
        f"{name}: {f} listed but missing" for f in sorted(set(listed) - set(actual))
    ]
    problems += [
        f"{name}: {f} changed"
        for f in sorted(set(actual) & set(listed))
        if actual[f] != listed[f]
    ]
    return problems


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def all_problems(oracles, cases, variants):
    flag_names = set(load(ROOT / "expected" / "flags.json")["flags"])
    problems = []
    for name, exp in oracles.items():
        problems += oracle_problems(name, exp, flag_names)
    for name, case in cases.items():
        exp = oracles.get(case.get("expected"))
        if exp is None:
            problems.append(f"{name}: expected {case.get('expected')!r} not found")
        else:
            problems += case_problems(name, case, exp)
    for v in variants:
        if v["case"] not in cases:
            problems.append(f"variant {v['name']}: unknown case {v['case']!r}")
        if not (ROOT / "variants" / v["fixture"]).is_file():
            problems.append(f"variant {v['name']}: fixture {v['fixture']!r} not found")
        if v.get("expected"):
            path = ROOT / "variants" / "expected" / v["expected"]
            problems += (
                output_problems(v["name"], load(path)["output"])
                if path.is_file()
                else [f"variant {v['name']}: no expected table"]
            )
        elif not v.get("mustContain"):
            problems.append(f"variant {v['name']}: needs mustContain or expected")
    return problems


def main() -> int:
    oracles = {
        p.name: load(p)
        for p in sorted((ROOT / "expected").glob("*.json"))
        if p.name != "flags.json"
    }
    cases = {
        p.stem: load(p)
        for p in sorted((ROOT / "reference-m" / "decisions").glob("*.json"))
    }
    variants = load(ROOT / "variants" / "variants.json")
    if "--self-test" in sys.argv:
        name = "identifiants.xlsx.complet.json"
        mutants = []
        m = copy.deepcopy(oracles)
        m[name]["flags"][0]["flag"] = "inventedFlag"
        mutants.append(("unknown flag", m, cases))
        m = copy.deepcopy(oracles)
        m[name]["output"]["rows"][0]["cells"].pop()
        mutants.append(("missing cell", m, cases))
        m = copy.deepcopy(oracles)
        m[name]["flags"] = [
            f for f in m[name]["flags"] if f["flag"] != "mNotEquivalent"
        ]
        mutants.append(("override without flag", m, cases))
        c = copy.deepcopy(cases)
        c["identifiants.xlsx.complet"]["decisions"]["Types"][0]["Type"] = "number"
        mutants.append(("type not implied by the oracle", oracles, c))
        for label, o, c in mutants:
            if not all_problems(o, c, variants):
                print(f"self-test FAILED: {label} was accepted")
                return 1
        print(f"self-test ok: {len(mutants)} broken oracles refused")
        return 0
    problems = all_problems(oracles, cases, variants) + sums_problems()
    for p in problems:
        print(p)
    print(
        f"{len(oracles)} oracles, {len(cases)} cases, {len(variants)} variants: {'OK' if not problems else f'{len(problems)} problems'}"
    )
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
