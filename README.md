# Nettoyeur de tableaux local

Comment fonctionne l'outil : [article en français](https://www.custom-digital-services.com/blog/nettoyer-export-excel-csv-navigateur-power-query/?utm_source=github&utm_medium=readme&utm_campaign=nettoyeur-tableaux-local) · How it works: [English article](https://www.custom-digital-services.com/en-us/blog/nettoyer-export-excel-csv-navigateur-power-query/?utm_source=github&utm_medium=readme&utm_campaign=nettoyeur-tableaux-local)

[Guide français](docs/guide-fr.md) · [English guide](docs/guide-en.md) · [English overview](#local-spreadsheet-cleaner)

Préparez un export Excel ou CSV pour Power BI ou Power Apps dans votre navigateur.
L'outil est gratuit et distribué sous [licence MIT](LICENSE).

1. Déposez un fichier `.xlsx`, `.csv` ou `.txt` délimité, ou essayez les [contacts fictifs](examples/contacts.csv).
2. Vérifiez la feuille, l'en-tête et la locale des données. Choisissez les règles et l'ordre des dates ambiguës.
3. Comparez les valeurs avant et après nettoyage. Téléchargez le XLSX, le CSV ou le script Power Query M.

### Confidentialité

Tout le traitement a lieu dans un worker du navigateur. Une fois l'outil prêt, la page
ouverte fonctionne hors connexion. Un rechargement nécessite l'accès aux ressources de l'application.
Seule la langue de l'interface est mémorisée dans `localStorage`. Les fichiers téléchargés restent sur
votre appareil. Le script M contient le nom du fichier, les en-têtes et les décisions de nettoyage.
Vérifiez-les avant de partager le script.

### Préférez le XLSX

Le CSV ne porte pas les types. Excel peut lire `+33612345678` comme un nombre.
Dans la mesure avec Excel 365 en français, l'apostrophe était visible et un réenregistrement en ANSI
a remplacé `＝` par `?`. OWASP juge le préfixe non fiable après réenregistrement. Le XLSX conserve les
textes tels quels. L'export reprend les valeurs de la feuille choisie. Pour Power Apps, créez un tableau
dans Excel avec Ctrl+T.

### Limites

Les seuils sont de 32 Mio, 2 millions de cellules, 160 Mio décompressés et un ratio de 200
par entrée ZIP. Mesure du 14 décembre 2026 dans Chromium : 2 millions de cellules (22,8 Mo)
s'affichent en 12 s et s'exportent en 3 s. Le XLSX refuse les cellules de plus de 32 767 caractères. Le journal est
limité à 1 048 576 lignes. Avec le verrou Texte, le nettoyeur conserve le 29/02/1900 fictif.
Power Query lit la série 60 comme le 1er mars 1900 et peut associer les heures seules au
31 décembre 1899. Le script garde les dates-heures complètes sans verrou Texte. Il restitue
les heures seules avec fractions de seconde en texte si le format est uniforme.
Une colonne déjà bloquée par des valeurs invalides n'affiche pas ses autres motifs (précision,
date avant 1900) : elle reste en texte dans tous les cas. Une ligne vide en fin de tableau disparaît
quand on rouvre un XLSX exporté, car le classeur ne garde aucune cellule pour elle. La protection
CSV contrôle chaque cellule : un début de formule réparti sur deux cellules voisines (`Tarif;+1` puis
`2+3`) n'est pas détecté si le fichier est ouvert avec un autre séparateur que celui choisi. Quand
deux séparateurs découpent chaque ligne en autant de champs, l'outil choisit dans cet ordre : point-virgule,
tabulation, barre verticale, virgule. Un CSV à virgules dont l'en-tête et les notes entre guillemets
comptent autant de barres verticales que de virgules est donc lu avec la barre verticale : l'aperçu le
montre, choisissez alors la virgule dans la liste Séparateur.
Consultez les avertissements avant d'utiliser le M.

### Vérifier chaque nouvel export avec Power Query

Le script M compare les valeurs d'origine des en-têtes. Si une valeur numérique est inférieure à
0,0001 en valeur absolue (hors zéro) ou atteint 10^21, Power Query peut écrire le nom de la colonne
différemment. Utilisez des en-têtes en texte si leur orthographe doit rester identique. Sans ligne
d'en-tête, seuls les exports XLSX et CSV sont proposés, car le script ne pourrait pas détecter une
permutation de colonnes. Deux colonnes dont l'en-tête est identique ou vide dans le fichier
source peuvent échanger leur place sans que le script s'arrête : donnez-leur des en-têtes distincts.

Sans conversion numérique, « 01000 » en texte peut côtoyer 1,5 en nombre. Si vous activez
la conversion avec la protection des codes, cette colonne reste en texte. Le verrou Nombre
ou la conversion sans protection supprime les zéros initiaux en cas de réussite.
L'aperçu affiche l'avertissement en même temps que le résultat. Le verrou Nombre reste
valable lors des actualisations suivantes.

Le script contrôle les champs CSV en trop à partir de l'en-tête, même après un champ vide
ou dans un enregistrement multiligne. Il signale la ligne du fichier.

Power Query recharge le classeur modifié sans lire les formats de cellule. Le script reprend
une largeur de code uniforme et le format unique d'une colonne verrouillée en Texte. Si les
largeurs diffèrent, les zéros de remplissage peuvent disparaître. Si les formats diffèrent,
le script utilise un format texte fixe qui peut révéler des parties masquées d'une date.
Le nettoyeur signale ces écarts avant l'export. Si une colonne mélangeait heures, durées
ou nombres à la génération, le script arrête le dédoublonnage lorsqu'il supprimerait une
ligne contenant un nombre.

Le nettoyeur bloque les pertes de précision détectées. Il signale les entiers convertis au-delà
de 2^53 même si leur conversion est exacte.
Le script M réutilise les choix du fichier initial. Si une nouvelle valeur très précise apparaît le
mois suivant dans une colonne déjà convertie, `Number.From` peut l'arrondir sans avertissement.
Repassez le fichier dans le nettoyeur avant l'actualisation pour contrôler ces montants.

## Installation et vérification

Utilisez Node.js 22.12 ou plus récent et le fichier de verrouillage fourni. Depuis la racine, lancez
`npm ci --ignore-scripts` puis `npm run build` et `npm run serve:dist`. Ouvrez
`http://127.0.0.1:4173/outils/nettoyeur-tableaux/app/`. Le dossier `dist/` est statique.
La politique de sécurité du build interdit les connexions réseau depuis le code de l'application.

| Commande / Command                                      | Usage FR                                                          | Purpose EN                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run verify`                                        | Types, lint, formatage, couverture et build                       | Types, lint, format, coverage and build                            |
| `npm run dev`                                           | Développement Vite                                                | Vite development                                                   |
| `npm run lint`, `npm run typecheck`                     | Analyse statique                                                  | Static checks                                                      |
| `npm run format`, `npm run format:write`                | Vérifier ou appliquer le formatage                                | Check or apply formatting                                          |
| `npm test`, `npm run test:watch`                        | Tests ponctuels ou continus                                       | Run or watch tests                                                 |
| `npm run test:coverage`                                 | Seuils du moteur, 95 % des lignes et 90 % des branches            | Core thresholds, 95% lines and 90% branches                        |
| `npm run check:licenses`                                | Contrôle des licences de production, rapport de développement     | Production license gate and development report                     |
| `npm run build`                                         | Compilation et contrôle de la distribution                        | Build and inspect output                                           |
| `npm run preview`, `npm run serve:dist`                 | Prévisualisation Vite ou service statique du build                | Vite preview or static build server                                |
| `npx playwright install` puis / then `npm run test:e2e` | Chromium, Firefox et WebKit après compilation                     | Chromium, Firefox and WebKit after building                        |
| `npm run acceptance:m`                                  | Scripts dans `acceptance-out/m/`                                  | Write scripts to `acceptance-out/m/`                               |
| `npm run acceptance:excel`                              | Exports dans `acceptance-out/`                                    | Write workbooks and CSVs to `acceptance-out/`                      |
| `npm run measure`                                       | Avec `serve:dist` actif, mesurer 10 000, 50 000 et 100 000 lignes | With `serve:dist` running, time 10k, 50k and 100k rows in Chromium |
| `python acceptance/scripts/check-oracles.py`            | Intégrité du banc                                                 | Verify reference data                                              |

Les vérifications sous Excel et Power Query réels nécessitent Windows et Excel 365. Fermez les classeurs
et les sessions Excel en arrière-plan avant de lancer le banc, qui ferme les processus Excel sans fenêtre.
Exécutez `python acceptance/scripts/run-bench.py --m-dir acceptance-out/m --out acceptance-out/bench`.

### Veille SheetJS manuelle, 14 décembre 2026

Le paquet local `vendor/xlsx-0.20.3.tgz` est
hors des mises à jour npm automatiques. Son empreinte SHA-256 est
`8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`.
Avant chaque publication, consulter les avis de sécurité et les versions de SheetJS, contrôler
l'origine et l'empreinte de toute nouvelle archive, mettre à jour le verrouillage et les
[licences tierces](THIRD-PARTY-LICENSES.txt), puis rejouer le banc.

Microsoft, Excel, Power BI, Power Apps et Power Query sont des marques du groupe Microsoft. Outil indépendant, sans lien avec Microsoft.

## Local spreadsheet cleaner

Prepare an Excel or delimited text export for Power BI or Power Apps in your browser. This free tool
is available under the [MIT license](LICENSE).

1. Drop a `.xlsx`, `.csv` or delimited `.txt` file, or try the [fictional contacts](examples/contacts-en.csv).
2. Check the sheet, header and data locale. Pick rules and resolve ambiguous dates.
3. Compare the original and cleaned values, then download XLSX, CSV or Power Query M.

### Privacy

A browser worker processes your file locally. The open tab works offline once ready.
Reloading requires access to the application files. Only the interface language is stored in
`localStorage`. Downloads stay on your device. Check the source file name, headers and decisions
in the M script before sharing it.

### Prefer XLSX

CSV carries no data types. Excel may read `+33612345678` as a number. In the French
Excel 365 measurement, the apostrophe was visible and saving again in ANSI changed `＝` to `?`.
OWASP considers prefix protection unreliable after resaving. XLSX preserves literal text. Only
the selected sheet's values are exported. Create a table with Ctrl+T in Excel for Power Apps.

### Limits

Budgets are 32 MiB, 2 million cells, 160 MiB expanded and a maximum compression ratio of 200
per ZIP entry. Measured on December 14, 2026 in Chromium: 2 million cells (22.8 MB) preview in
12 s and export in 3 s. XLSX rejects cells over 32,767 characters. The log stops at 1,048,576 rows.
The cleaner's Text lock preserves the fictitious February 29, 1900. Power Query reads serial
60 as March 1, 1900 and may assign times to December 31, 1899. The script keeps full date-times
unless locked to Text. It returns standalone fractional times as text when the format is uniform.
A column already blocked by invalid values
does not list its other reasons (precision, date before 1900) and stays text. A trailing empty row disappears
when an exported XLSX is opened again, because the workbook keeps no cell for it. CSV protection checks
each cell: a formula start split across two neighbouring cells (`Tarif;+1` then `2+3`) is not detected
when the file is opened with a separator other than the one chosen. When two delimiters split every line
into the same number of fields, the tool picks them in this order: semicolon, tab, pipe, comma. A comma CSV
whose header and quoted notes hold as many pipes as commas is therefore read with the pipe: the preview
shows it, then pick the comma in the Delimiter list. Review the warnings before using M.

### Check each new export before refreshing Power Query

The M script compares the original header values. For a nonzero numeric header with an absolute
value below 0.0001 or at least 10^21, Power Query may spell the column name differently. Use text
headers when the exact name matters. Without a header row, only XLSX and CSV exports are available
because the script could not detect reordered columns. Two columns whose source headers are identical
or empty can swap places without stopping the script: give them distinct headers.

Without numeric conversion, "01000" can stay text alongside the number 1.5. If you enable
conversion with code protection on, this column stays text. The Number lock or conversion
without protection drops leading zeros if conversion succeeds. The preview shows the warning
alongside the result. The Number lock also applies to future refreshes.

The script checks for extra CSV fields from the header onward, even after an empty field or
in a multiline record. It reports the original file line.

Power Query reloads edited workbooks without reading cell formats. The script reuses a uniform
code width and a single format for a column locked to Text. Mixed widths can lose padding.
Mixed formats use a fixed text format that may reveal hidden date parts. The cleaner warns
about these differences before export. If a column mixed times, durations or numbers when
the script was generated, the script stops deduplication when it would remove a row
containing a number.

The cleaner blocks detected precision loss. It flags converted integers above 2^53 even when
the conversion is exact.
The M script reuses the initial file's decisions. If a new high-precision amount appears next month
in a column already selected for conversion, `Number.From` may round it without warning.
Run the new file through the cleaner before refreshing to check those amounts.

### Installation

Use Node.js 22.12 or later. Run `npm ci --ignore-scripts`, `npm run build` and `npm run serve:dist`
from the repository root. Open `http://127.0.0.1:4173/outils/nettoyeur-tableaux/app/`.
The static build is in `dist/`. See the bilingual command table above for tests and acceptance exports.
Running the real Power Query bench requires Windows and Excel 365. Close background Excel sessions
first because the bench terminates Excel processes without a visible window.

### Manual SheetJS review, December 14, 2026

The vendored `xlsx-0.20.3.tgz` is outside automated npm
updates. Its SHA-256 is `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`.
Before each release, check SheetJS advisories and releases, verify the provenance and hash of a new
archive, update the lockfile and [third-party notices](THIRD-PARTY-LICENSES.txt), then rerun the bench.

## À propos / About

Outil conçu et maintenu par [Kevin Tomas](https://www.custom-digital-services.com/?utm_source=github&utm_medium=readme&utm_campaign=nettoyeur-tableaux-local), freelance Power
Platform et IA Microsoft (Custom Digital Services). Version en ligne :
[www.custom-digital-services.com/outils/nettoyeur-tableaux](https://www.custom-digital-services.com/outils/nettoyeur-tableaux/?utm_source=github&utm_medium=readme&utm_campaign=nettoyeur-tableaux-local).

Built and maintained by Kevin Tomas, freelance Power Platform and Microsoft AI consultant (Custom Digital
Services). Try it online:
[www.custom-digital-services.com/en-us/outils/nettoyeur-tableaux](https://www.custom-digital-services.com/en-us/outils/nettoyeur-tableaux/?utm_source=github&utm_medium=readme&utm_campaign=nettoyeur-tableaux-local).

Microsoft, Excel, Power BI, Power Apps and Power Query are trademarks of the Microsoft group of companies. This independent tool is unaffiliated with Microsoft.
