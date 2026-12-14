"""Write three copies of fixtures/decale.xlsx (cells in B3:C5) whose <dimension> tag lies, as some writers
emit it. Only the sheet XML changes.
- decale-dimension-fausse.xlsx: A1:E9, larger than the cells.
- decale-dimension-courte.xlsx: B3:B4, smaller than the cells (Power Query reads only B3:B4, measured).
- decale-dimension-a1.xlsx: A1, the single-cell form (Power Query reads the real range B3:C5, measured)."""
import re
import zipfile
from pathlib import Path

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"
TARGETS = {
    "decale-dimension-fausse.xlsx": "A1:E9",
    "decale-dimension-courte.xlsx": "B3:B4",
    "decale-dimension-a1.xlsx": "A1",
}
with zipfile.ZipFile(FIXTURES / "decale.xlsx") as src:
    members = [(item, src.read(item.filename)) for item in src.infolist()]
for name, ref in TARGETS.items():
    with zipfile.ZipFile(FIXTURES / name, "w", zipfile.ZIP_DEFLATED) as out:
        for item, data in members:
            if item.filename == "xl/worksheets/sheet1.xml":
                text, count = re.subn(r'<dimension ref="[^"]*"/>', f'<dimension ref="{ref}"/>', data.decode("utf-8"))
                if count != 1:
                    raise SystemExit("dimension tag not found once in decale.xlsx")
                data = text.encode("utf-8")
            out.writestr(item, data)
    print("written", name)
