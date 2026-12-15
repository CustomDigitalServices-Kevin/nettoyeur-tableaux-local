"""Write the byte-defined fixtures (CSV, text, broken files) and the CSV "next month" variants. Every byte
is written here, so a fixture can be rebuilt and checked against fixtures/SHA256SUMS.
Usage: python make-text-fixtures.py [out-folder]   (fixtures and variants both go to out-folder when given)"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "fixtures"
VARIANTS_OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "variants"

LIMITES = (
    'sep=;\r\nCode;Libellé;Montant;Commentaire\r\n01000;"Café ""Le Zinc""";1 234,56;"ligne 1\r\nligne 2"\r\n'
    "06000;Crème;12,5;\r\n75008;Été;-45,00;trop;de;champs\r\n13001;Noël\r\n"
)
EN_HEAD = b'Code,Label,Amount,Date\n01000,"Smith, John","1,234.56",03/04/2025\n06000,Doe,"2,000.00",04/13/2025\n'
FILES = {
    "csv-cas-limites-utf8.csv": LIMITES.encode("utf-8"),
    "csv-cas-limites-utf8-bom.csv": b"\xef\xbb\xbf" + LIMITES.encode("utf-8"),
    "csv-cas-limites-1252.csv": LIMITES.encode("cp1252"),
    "csv-utf16le-bom.txt": b"\xff\xfe"
    + "Code\tNom\tMontant\r\n01000\tDupont\t1 234,56\r\n".encode("utf-16-le"),
    "csv-vide.csv": b"",
    "csv-binaire-corrompu.csv": bytes(range(256)) * 4,
    "pas-un-classeur.xlsx": b"PK\x03\x04" + b"\x00" * 200,
    # aligned: the extra field is at the end of line 4, every other field is quoted where needed
    "csv-virgule-en.csv": EN_HEAD + b'75008,Roe,"1,234.56",05/06/2025,extra\n',
    # shifted: "1,234.56" is not quoted on line 4, so Amount gets 1 and Date gets 234.56
    "csv-virgule-en-decale.csv": EN_HEAD + b"75008,Roe,1,234.56,05/06/2025\n",
}

OUT.mkdir(parents=True, exist_ok=True)
for name, data in FILES.items():
    (OUT / name).write_bytes(data)
# xlsx-tronque.xlsx = the first 4000 bytes of export-crm-fictif.xlsx (a cut download)
(OUT / "xlsx-tronque.xlsx").write_bytes(
    (ROOT / "fixtures" / "export-crm-fictif.xlsx").read_bytes()[:4000]
)

# Variants: one line gets a field more than the header.
crm_lines = (ROOT / "fixtures" / "export-crm-fictif-utf8.csv").read_bytes().split(b"\r\n")
crm_lines[4] += b";champ en trop"
VARIANTS_OUT.mkdir(parents=True, exist_ok=True)
(VARIANTS_OUT / "crm-champ-en-trop.csv").write_bytes(b"\r\n".join(crm_lines))
(VARIANTS_OUT / "csv-virgule-en-champ-en-trop.csv").write_bytes(FILES["csv-virgule-en.csv"] + b"13001,Lee,5.00,06/07/2025,x,y\n")
for name, record in {
    "f": b"13001,Lee,5.00,06/07/2025,x,,Information importante\n",
    "far": b"13001,Lee,5.00,06/07/2025,x" + b"," * 40 + b"loin\n",
    "multi": b'13001,"Lee\nsecond line","a\nb",06/07/2025,x,,,,"z\ny"\n',
    "quote": b'13001,ab"c,5.00,06/07/2025,"multi\nline",,x\n',
}.items():
    (VARIANTS_OUT / f"csv-virgule-en-n03-{name}.csv").write_bytes(FILES["csv-virgule-en.csv"] + record)
print(f"written {len(FILES) + 1} fixtures to {OUT} and 6 variants to {VARIANTS_OUT}")
