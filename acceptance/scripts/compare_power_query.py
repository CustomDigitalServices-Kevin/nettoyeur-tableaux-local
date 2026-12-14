"""Compare the labelled Power Query output of run-power-query.ps1 with an expected/*.json table.

Checks column names and order, every cell value AND its M type, and the declared column types.
`powerQueryOverrides` in the expected file lists the cells where Power Query is known to read the
source differently from the export (series 60, time of day, mixed code widths): each gives the cell
Power Query must return, and a reason from flags.json (`mNotEquivalent`).
Run with --self-test to prove that a wrong value, a wrong type or a wrong column name fails.
"""
import copy, json, sys

TYPE_NAMES = {"t": "Text.Type", "n": "Number.Type", "d": "Date.Type", "dt": "DateTime.Type", "b": "Logical.Type"}


def expected_label(cell):
    if cell is None or cell.get("t") in (None, "z"):
        return ("null", None)
    t, v = cell["t"], cell.get("v")
    if t == "s":
        return ("t", v)
    if t == "n":
        return ("n", float(v))
    if t == "d":
        return ("dt", v.replace("T", " ")) if len(v) > 10 else ("d", v)
    if t == "b":
        return ("b", "true" if v else "false")
    raise ValueError(f"unknown expected cell type {t!r}")


def got_label(text):
    if text is None:
        return ("missing", None)
    if text == "null":
        return ("null", None)
    kind, _, value = text.partition(":")
    if kind == "n":
        return ("n", float(value))
    if kind == "dt" and value.endswith(":00"):
        value = value[:-3]
    return (kind, value)


def declared_type(cells):
    kinds = {expected_label(c)[0] for c in cells} - {"null"}
    if len(kinds) == 1:
        return TYPE_NAMES.get(kinds.pop(), "Any.Type")
    return "Any.Type"


def power_query_view(exp):
    """The expected table as Power Query must return it: the export with the listed overrides."""
    view = copy.deepcopy(exp)
    columns = view["output"]["columns"]
    rows = {r["sourceRow"]: r for r in view["output"]["rows"]}
    for o in view.get("powerQueryOverrides", []):
        if o["sourceRow"] not in rows or o["column"] not in columns or not o.get("reason"):
            raise ValueError(f"bad override {o!r}")
        rows[o["sourceRow"]]["cells"][columns.index(o["column"])] = o["m"]
    return view


def compare(out, exp):
    errors = []
    exp = power_query_view(exp)
    if out.get("error"):
        return ["power query error: " + out["error"]]
    rows = [[c["v"] for c in r] for r in out["labeled"][1:]]
    header = [h[2:] if isinstance(h, str) and h.startswith("h:") else h for h in rows[0]]
    data = rows[1:]
    want_cols = exp["output"]["columns"]
    if header != want_cols:
        errors.append(f"columns differ:\n  got {header}\n  exp {want_cols}")
    want_rows = exp["output"]["rows"]
    if len(data) != len(want_rows):
        errors.append(f"row count {len(data)} != {len(want_rows)}")
    for got, want in zip(data, want_rows):
        for j, (g, w) in enumerate(zip(got, want["cells"])):
            gk, gv = got_label(g)
            wk, wv = expected_label(w)
            same = gk == wk and (abs(gv - wv) < 1e-9 if wk == "n" and gv is not None else gv == wv)
            if not same:
                name = header[j] if j < len(header) else j
                errors.append(f"row {want['sourceRow']} col {name}: got {g!r} want {wk}:{wv!r}")
    declared = {r[0]["v"]: r[2]["v"] for r in out["schema"][1:]}
    for j, col in enumerate(want_cols):
        want_type = declared_type([r["cells"][j] for r in want_rows])
        if declared.get(col) != want_type:
            errors.append(f"declared type of {col}: got {declared.get(col)} want {want_type}")
    return errors


def self_test(out, exp):
    base = compare(out, exp)
    if base:
        sys.exit("self-test needs a matching pair first:\n" + "\n".join(base))
    mutants = []
    m = copy.deepcopy(exp); m["output"]["columns"][0] += "x"; mutants.append(("column name", m))
    m = copy.deepcopy(exp)
    cell = next((c for r in m["output"]["rows"] for c in r["cells"] if c and c.get("t") == "s"), None)
    if cell is not None:
        cell["v"] += "x"; mutants.append(("text value", m))
    m = copy.deepcopy(exp)
    cell = next((c for r in m["output"]["rows"] for c in r["cells"] if c and c.get("t") in ("n", "d")), None)
    if cell is not None:
        cell["t"] = "s"; cell["v"] = str(cell["v"]); mutants.append(("cell type", m))
    if exp.get("powerQueryOverrides"):
        m = copy.deepcopy(exp); m["powerQueryOverrides"].pop(); mutants.append(("missing override", m))
    for label, mutant in mutants:
        if not compare(out, mutant):
            sys.exit(f"self-test FAILED: a wrong {label} was not detected")
    print(f"self-test ok: {len(mutants)} mutations detected")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--self-test"]
    out = json.load(open(args[0], encoding="utf-8-sig"))
    exp = json.load(open(args[1], encoding="utf-8"))
    if "--self-test" in sys.argv:
        self_test(out, exp)
        sys.exit(0)
    errs = compare(out, exp)
    print("\n".join(errs) if errs else "MATCH")
    sys.exit(1 if errs else 0)
