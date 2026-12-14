# Assertions d'acceptation

Écrites par Claude le 2026-12-14 avant le code, révisées après le tour 2 du contre-avis (registre `T2-n`).
Fichiers en lecture seule pour l'exécutant. Chaque puce devient au moins un test automatisé dans
`e2e/acceptance.spec.ts` ou `src/**/*.acceptance.test.ts`, qui cite l'identifiant (`A-DAT-1`...).
Les tables complètes sont dans les `*.json` voisins ; `flags.json` donne la liste fermée des signalements.

## Définitions

- Ordre du traitement : lecture, erreurs Excel en texte, en-tête, espaces (invisibles retirés partout, blancs
  aux bords, sauts de ligne internes en option, suites d'espaces en option), codes, lignes vides, colonnes
  vides, doublons, nombres, dates, types.
- Liste des blancs retirés aux bords et liste des invisibles retirés partout : celles de
  `../reference-m/corps.m` (`Blanks`, `Invisible`). Le moteur n'utilise jamais `trim()` ni `\s` (T2-40).
- Réduction des espaces : une suite de 2 caractères ou plus parmi espace, U+00A0, U+202F devient une espace ;
  une insécable isolée reste (séparateur de milliers français) (T2-1).
- Un compteur compte les cellules modifiées à son étape, avant les étapes suivantes : `cellsTrimmed` compte
  aussi une cellule d'une ligne supprimée ensuite comme doublon (T2-30).
- Profil d'une colonne : calculé sur les lignes qui sortent de l'étape doublons (T2-13).
- Une date dont le jour égale le mois (`05/05/2025`) donne la même date dans les deux ordres : elle n'est ni
  ambiguë ni un vote (`sameInBothOrders`).
- Conversion tout ou rien par colonne : une seule valeur non convertible et la colonne reste en texte.
- Script M : il rejoue les décisions prises sur ce fichier. Forme imposée : en-tête dans la langue de
  l'interface, `FilePath`, record `Decisions`, record `Messages` dans la langue de l'interface (textes de
  `../reference-m/messages.json`), puis le texte exact de `corps.m` (générateur de référence :
  `../scripts/build-reference-m.py`). Identifiants M en anglais, messages et commentaires en FR ou EN.
- Écart voulu entre le M et l'export : une cellule que Power Query lit autrement que l'export (série 60,
  heure seule, largeurs de code mélangées) est listée dans `powerQueryOverrides` de l'oracle avec la valeur
  que Power Query rend, et la colonne porte le signalement `mNotEquivalent` avec la même raison ;
  `../scripts/check-oracles.py` refuse un écart sans signalement.
- Banc local : `../scripts/run-bench.py` exécute chaque cas de `../reference-m/decisions/` dans Power Query
  réel et compare valeurs, types de cellule et types déclarés ; `../scripts/check-oracles.py` vérifie sans
  Excel le schéma des oracles, leur accord avec les décisions et `../fixtures/SHA256SUMS`.

## Fichier CRM (`export-crm-fictif.*`)

- A-CRM-1 : chaque oracle CRM est reproduit, par sortie (T2-4) :
  - moteur TS : tout le JSON (colonnes, valeurs, types, profil, compteurs, signalements, `removedRows`) ;
  - XLSX exporté relu par Excel réel : colonnes, valeurs, types et formats de cellule, compteurs de la feuille Journal ;
  - script M dans Power Query réel (`run-bench.py`) : colonnes, valeurs et type de chaque cellule, type déclaré de chaque colonne.
    Le comparateur échoue sur une valeur, un type ou un nom de colonne faussé (`compare_power_query.py --self-test`).
- A-CRM-2 : ligne d'en-tête détectée = ligne 3 ; titre (ligne 1) et ligne 2 vide exclus des données et des compteurs.
- A-CRM-3 : sans choix, « Date de création » (JJ/MM proposé ; défaut : 5 valeurs JJ/MM seulement, 1 ambiguë,
  1 identique dans les deux ordres ; complet : 4, 1, 1) et « Date relance » (aucun ordre proposé ; défaut :
  6 ambiguës et 1 identique ; complet : 5 et 1) restent du texte et l'interface affiche le choix requis ;
  la confirmation de l'ordre convertit toute la colonne.
- A-CRM-4 : CSV ANSI : UTF-8 strict échoue, Windows-1252 proposé, accents des en-têtes corrects après
  acceptation ; avis `ansiQuestionMarks` avec les 2 cellules qui contiennent « ? » (lignes 5 et 6) (T2-39).
- A-CRM-5 : `codeColumn` est émis pour Code postal et SIRET dans les cinq scénarios ; `mixedColumn` pour
  « Montant HT » dans le xlsx par défaut (1 nombre, 6 textes) ; `removedRows` liste les lignes 7 et 11 (vides)
  et, avec les doublons retirés, la ligne 9 (doublon de la ligne 4) (T2-36).
- A-CRM-6 : variantes « mois suivant » (`../variants/variants.json`) : le script M du CRM s'arrête avec un
  message qui nomme la cause sur colonnes permutées, colonne supprimée comme vide qui reçoit une valeur,
  montant non numérique, montant mal groupé (`1 2,5`), date invalide, code non entier, code au-delà de
  2^53 - 1, feuille renommée, ligne CSV avec un champ de trop ; sur un fichier du mois suivant de même
  structure il s'exécute et rend la table attendue (`../variants/expected/crm-mois-suivant.json` : 7 lignes,
  `02000`, 9999,99) (T2-7). Les messages anglais sont vérifiés par deux variantes (`dates-1904`,
  `csv-virgule-en`).

## Dates (`dates-1900.xlsx`, `dates-1904.xlsx`)

- A-DAT-1 : « Date mixte » (`13/04/2025`, `03/04/2025`, `04/13/2025`, `25/12/2024`) = colonne incohérente,
  jamais convertie, même si l'utilisateur coche la conversion des dates ; `03/04/2025` reste le texte `03/04/2025`.
- A-DAT-2 : « Date ambiguë » (4 valeurs toutes ambiguës) : aucune conversion sans choix ; avec JJ/MM :
  2025-04-03, 2025-06-05, 2025-08-07, 2025-03-02 ; avec MM/JJ : 2025-03-04, 2025-05-06, 2025-07-08, 2025-02-03.
- A-DAT-3 : « Date série » (45750, 59, 60, 61, système 1900) : 2025-04-03, 1900-02-28, puis 60 exporté en
  nombre au format date, affiché 29/02/1900 par Excel et signalé `fictitiousDate` (Power Query lit
  1900-03-01, écart écrit dans l'interface et déclaré dans l'oracle, `mNotEquivalent` raison
  `fictitiousDate`), puis 1900-03-01 ; la même exemption vaut
  pour un doublon dans cette colonne ; aucune valeur décalée d'un jour selon le fuseau (tests rejoués sous
  `TZ=Pacific/Auckland` et `TZ=America/Los_Angeles`) (T2-15, T2-34).
- A-DAT-4 : 1904 : 44288 = 2025-04-03 et 0 = 1904-01-01 (le classeur dit `date1904`) ; Power Query lit les
  mêmes dates (banc `dates-1904.xlsx.defaut`).
- A-DAT-5 : « Heure » : 0,5, 0,25 et 0,75 (`hh:mm`) restent des heures (nombre et format `hh:mm` en XLSX,
  `12:00` en CSV) ; 1,5 (`[h]:mm`) reste une durée `36:00` ; jamais une date (T2-14). Power Query lit une
  heure seule comme la date-heure 1899-12-31 hh:mm (mesuré) : écart déclaré `timeOfDay`, colonne non typée
  dans le M (banc `dates-1900.xlsx.complet`).
- A-DAT-6 : « Date heure » garde l'heure (45750,75 = 2025-04-03 18:00).
- A-DAT-7 : « Année courte » (`03/04/25`...) jamais convertie, signalée.
- A-DAT-8 : « Date invalide » (`31/02/2025`, `30/02/2024`, `29/02/2025` ; `29/02/2024` est valide) : colonne
  incohérente, toutes ses cellules restent du texte, diagnostic par cellule invalide (T2-13).
- A-DAT-9 : « Date ISO » : `2025-13-01` invalide, donc colonne incohérente : les quatre cellules restent du
  texte, `2025-13-01` diagnostiquée.
- A-DAT-10 : aucune date affichée ou exportée à partir du texte `w` de SheetJS : « Date série » est au format
  intégré 14, que SheetJS lit `m/d/yy` et affiche `4/3/25` pour 45750 ; attendu 03/04/2025.
- A-DAT-11 : une colonne dont toutes les dates ont jour = mois se convertit sans choix d'ordre.
- A-DAT-12 : une date antérieure au 1er janvier 1900 (texte `15/08/1850`, conversion des dates cochée) bloque la
  conversion de sa colonne : la colonne reste en texte, signalement `conversionBlocked` raison `before1900` (une
  cellule XLSX ne peut pas porter une date avant 1900 : Excel afficherait `#####`). Le M ne convertit pas cette
  colonne.

## Identifiants (`identifiants.xlsx`)

Indices forts d'un code (T2-9) : texte `^0\d+$`, nombre au format `^0{2,}$`, entier de 12 chiffres ou plus,
texte `^\+\d+$`. Mots-clés d'en-tête comparés au mot entier, sans accents ni casse ; `tva` n'en fait pas partie.

- A-ID-1 : SIRET et EAN13 (nombres de 13 à 14 chiffres) mis en texte d'office (règle « Protéger les codes »,
  cochée par défaut, déverrouillable par colonne), exportés sans notation scientifique (`12345678900011`).
- A-ID-2 : IBAN, `+33612345678`, `0612345678`, `1E10` restent du texte ; `1E10` n'est jamais converti en 10000000000.
- A-ID-3 : « Long tronqué » (16 chiffres) : les 3 cellules signalées `precisionLimited` ; 9876543210987654
  dépasse 2^53, donc la colonne reste en nombres, non recomposée (T2-9, T2-35).
- A-NUM-1 : critère d'aller-retour. Un texte que la conversion des nombres transformerait bloque la conversion de
  sa colonne si le nombre double obtenu, réécrit sous sa forme décimale la plus courte, n'a pas la même valeur
  décimale que le texte (signe, chiffres sans zéros de tête ni zéros de fin après la virgule) : `conversionBlocked`
  raison `precision`, la colonne reste en texte et le M ne la convertit pas. `9007199254740993.25` (en-US) bloque ;
  `0.30000000000000004` et `1234567.890000000000` se convertissent. Un texte d'au plus 15 chiffres significatifs
  passe toujours. Limite écrite dans le README : le M du mois suivant convertit avec `Number.From` et arrondit sans
  le dire une valeur de ce genre apparue après coup.
- A-ID-4 : « Code postal num » (75008, 13001, 69001 en nombres, en-tête évocateur, aucun indice fort) :
  suggestion `possibleCode`, la colonne reste numérique tant que l'utilisateur ne la passe pas en texte.
- A-ID-5 : « Quantité », « Montant TVA », « Hôtel » et « Validé » restent des nombres, sans signalement.
- A-ID-6 : fichier CRM : « Code client » (`C-001`) et « Téléphone » (`06 12 34 56 78`) ne sont jamais des codes.
- A-ID-8 : les colonnes listées dans `Codes` du M sont exactement les colonnes signalées `codeColumn`, quel que
  soit l'indice fort (« Téléphone » d'`identifiants.xlsx`, indice `^\+\d+$`, y figure avec `Width` null).
- A-ID-7 : « Code site » (6000 au format `00000`, 6000 General, `06000` texte, 60000 au format `000000`) :
  XLSX recomposé cellule par cellule (`06000`, `6000`, `06000`, `060000`) ; le M est signalé `mNotEquivalent`
  pour cette colonne.

## Injection (`injection.xlsx`)

- A-INJ-1 : XLSX exporté relu par Excel réel : aucune cellule n'a de formule ; `=1+1` s'affiche `=1+1` ;
  `Date_x0020_de` (I17) reste `Date_x0020_de` (une séquence `_xHHHH_` écrite telle quelle serait décodée à la
  relecture : l'export l'écrit `_x005F_xHHHH_`).
- A-INJ-2 : CSV exporté avec « Protéger les formules » (coché par défaut). Préfixe `'` devant `=`, `+`, `-`,
  `@`, leurs variantes pleine largeur U+FF1D, U+FF0B, U+FF0D, U+FF20, tabulation, CR, LF initiaux (liste
  OWASP « CSV Injection »), sauf texte strictement numérique (`^[+-]?\d[\d .,U+00A0 U+202F]*$`) (T2-10).
  Format du CSV : UTF-8 avec BOM, CRLF, séparateur `;` en locale fr (`,` en en), nombres avec le séparateur
  décimal de la locale des données (`12,5`), champ entre guillemets seulement s'il contient le séparateur, `"`,
  CR ou LF (guillemets doublés). Feuille `Injection`, locale fr, autres règles par défaut :
  - Trim coché : sortie égale octet pour octet à `expected/csv/injection-trim.csv` ; 12 cellules protégées
    (A-INJ-2 et A-INJ-7) affichées.
  - Trim décoché : sortie égale octet pour octet à `expected/csv/injection-sans-trim.csv` (I7 ` =1+1`, espace
    initiale, non préfixé) ; 12 cellules protégées affichées.
  - Trim coché, séparateur `,` choisi dans l'interface : sortie égale octet pour octet à
    `expected/csv/injection-trim-virgule.csv` ; 12 cellules protégées.
  - Les nombres de « Montant » (`-45`...) ne sont jamais préfixés.
- A-INJ-3 : protection décochée : valeurs écrites telles quelles, avertissement affiché.
- A-INJ-4 : feuille `En-têtes` : le M nomme les colonnes `a"b`, `tab<TAB>x` et `#(lf) littéral` ; le
  générateur écrit `#(` sous la forme `#(#)(`, double les guillemets et code les caractères de contrôle en
  `#(XXXX)` ; le script s'exécute dans Power Query réel et rend ces trois noms exacts (T2-11).
- A-INJ-5 : `-45,00` (I9) et `+33612345678` (I2), textes strictement numériques, ne sont pas préfixés.
- A-INJ-7 : séparateur étranger. Excel découpe un CSV sur le séparateur de liste du poste, guillemets ou non :
  un CSV à `,` ouvert par Excel fr est coupé sur `;`, et sans protection `ACME;=1+1` et `a;-5+1` y deviennent
  des formules (mesure du lead, 2026-12-14). Règle : dans chaque cellule texte, après chaque `,` ou `;` (et un
  `"` éventuel), si la suite commence comme une formule (liste d'A-INJ-2) et que le morceau jusqu'au prochain
  séparateur du même caractère n'est pas strictement numérique, un `'` est inséré devant ce caractère (le
  morceau vu par un lecteur `;` garde ses virgules, et inversement : `Tarif;+1,2+3` devient `Tarif;'+1,2+3`,
  relecture CE2 du 2026-12-14) : `ACME;'=1+1` (I12),
  `x,'=1+1` (I13), `a;'-5+1` (I14), `x;"'=3+3"` (I16) ; `a;-5` (I15, morceau numérique) et `Paris, -5+1` (I18,
  espace) restent tels quels. La règle vaut pour les deux séparateurs. Une cellule ainsi modifiée est comptée
  avec les cellules protégées, listée dans l'interface et dans le Journal. Mesure : les trois CSV d'A-INJ-2
  ouverts dans Excel fr puis réenregistrés n'ont aucune formule (`expected/csv/injection-excel-mesure.json`).
  Excel en anglais non mesuré : `Workbooks.Open` avec `Local = false` découpe encore sur `;` et `OpenText`
  ne suit pas le chemin d'ouverture d'un fichier CSV ; la règle est symétrique.
- A-INJ-6 : mesure du lead sur l'export fr (`;`, virgule décimale) seulement, l'export en (`,`) n'est pas
  mesuré sur ce poste (Excel 365 fr, `scripts/check-csv-injection.ps1`, résultat
  `expected/csv/injection-excel-mesure.json`) sur les CSV d'A-INJ-2 ouverts par `Workbooks.Open` avec
  `Local = true`, puis réenregistrés par Excel en CSV (`xlCSV`, local) et rouverts : aucune formule, ni à
  l'ouverture ni après réenregistrement. Excel affiche l'apostrophe (`'=1+1`). Il lit `+33612345678` comme le
  nombre 33612345678, `-45,00` comme -45, et lit les montants `12,5` et `-45` comme des nombres ; son réenregistrement CSV est en ANSI et change `＝` en `?`.
  L'interface, le README et les guides le disent (le CSV ne porte pas les types ; un CSV réenregistré par Excel
  perd des caractères ; OWASP juge le préfixe non fiable après réenregistrement) et recommandent l'export XLSX,
  dont les textes ne deviennent jamais des formules (A-INJ-1). Test de l'outil : son CSV est égal aux fichiers
  d'A-INJ-2 (générés par `scripts/make-injection-csv.py`) ; le lead rejoue `check-csv-injection.ps1` sur
  l'export réel avant publication.

## Unicode (`unicode.xlsx`)

- A-UNI-1 : bords : NBSP, NNBSP, U+2007, U+2009, U+3000, tabulation, U+0085, U+200C et U+200D retirés aux bords seulement.
- A-UNI-2 : partout : U+200B, U+2060, U+FEFF, U+00AD retirés (`pro<SHY>duit` donne `produit`).
- A-UNI-3 : `👩‍💻` (ZWJ interne) et le texte persan avec ZWNJ interne restent identiques octet pour octet.
- A-UNI-4 : `ligne1\nligne2` inchangé par défaut ; avec « Remplacer les sauts de ligne » : `ligne1 ligne2`.
- A-UNI-5 : `a   b` inchangé par défaut ; avec « Réduire les espaces internes » : `a b`.
- A-UNI-6 : `"   "` et deux NBSP deviennent des cellules vides ; la ligne 22 (une espace, deux NBSP) devient
  une ligne vide et est retirée avec la règle des lignes vides.
- A-UNI-7 : chaque cas donne le même résultat dans Power Query réel (ordre `Text.Remove` puis `Text.Trim(_, Blanks)`).
- A-UNI-8 : la liste des blancs du moteur et la liste `Blanks` de `corps.m` sont générées depuis la même
  constante ; un test compare les deux, point de code par point de code.

## Formules, erreurs, booléens (`formules.xlsx`)

- A-FX-1 : choix de la feuille obligatoire quand le classeur en a plusieurs (`Formules`, `Annexe`).
- A-FX-2 : export en valeurs : `Double` = 20, 40 (nombres, aucune formule écrite) ; format `0` : pas un code.
- A-FX-3 : `#N/A`, `#DIV/0!` gardés en texte et signalés `errorValues` ; le M (étape `ErrorsAsText`) rend
  les mêmes textes (`formules.xlsx.defaut.json`, banc).
- A-FX-4 : booléens gardés en booléens.
- A-FX-5 : avertissement avant export : autres feuilles, mise en forme et formules non reprises.
- A-FX-6 : classeur dont une formule n'a pas de résultat mémorisé (fixture produite par SheetJS avec `f` sans
  `v`, générée dans le test) : export bloqué tant que l'utilisateur n'a pas confirmé, cellule signalée.

## En-têtes (`entetes.xlsx`, `sans-entete.xlsx`, `decale*.xlsx`)

Choix de conception : les noms suivent `Table.PromoteHeaders(_, [PromoteAllScalars = true, Culture = <locale
des données>])`, résultat mesuré au banc (probe16, T2-6). Aucune source Microsoft trouvée ne dit que la commande
« Utiliser la première ligne pour les en-têtes » génère cette option (advisor GPT factuel, F3) ; l'harmonisation (bords, suites d'espaces) s'applique avant :
- cellule texte : son texte ; cellule vide : `Column<position>` ; nombre, date, date-heure, booléen : texte
  dans la locale des données (fr-FR : `2024`, `1,5`, `01/01/2025`, `01/01/2025 18:30:00`, `true` ;
  en-US : `1.5`, `1/1/2025`, `1/1/2025 6:30:00 PM`) ;
- unicité, de gauche à droite avec un compteur commun à toute la ligne : un nom déjà pris reçoit `_<n>`
  avec le plus petit n supérieur au dernier n utilisé qui donne un nom libre (mesuré : `A, A, B, B` donne
  `A, A_1, B, B_2` ; `A, A_1, A, A` donne `A, A_1, A_2, A_3` ; `A, A, A, A_1` donne `A, A_1, A_2, A_1_3`).
- Le M compare la ligne d'en-tête lue aux valeurs d'origine typées (`2024`, `#date(2025, 1, 1)`) avant de
  renommer (banc `entetes.xlsx.types.defaut`).

- A-HDR-1 : en-tête détecté ligne 3 malgré le titre fusionné A1:D1 ; l'utilisateur peut choisir une autre ligne.
- A-HDR-2 : `Nom`, `Nom`, (vide), `Montant`, `Notes` donne `Nom`, `Nom_1`, `Column3`, `Montant`, `Notes`,
  avec ou sans harmonisation.
- A-HDR-3 : ligne `Total` signalée « ligne de total probable », jamais supprimée d'office.
- A-HDR-4 : ligne masquée (ligne 5) traitée comme les autres et signalée.
- A-HDR-5 : `sans-entete.xlsx` : option « pas de ligne d'en-tête » donne `Column1`, `Column2`, `Column3` et
  garde `01000` en texte.
- A-HDR-6 : `Notes` (en-tête sans données) est une colonne vide : retirée avec la règle des colonnes vides.
- A-HDR-7 : feuille `Noms` (`Column2`, vide, `Nom`, `Nom`, `Nom_1`, ` Nom`) : sans harmonisation `Column2`,
  `Column2_1`, `Nom`, `Nom_2`, `Nom_1`, ` Nom` ; avec : `Column2`, `Column2_1`, `Nom`, `Nom_2`, `Nom_1`, `Nom_3`.
- A-HDR-8 : `decale.xlsx` (B3:C5) : la grille commence en B3 comme `[Data]` de Power Query ; en-tête `Code`,
  `Nom`. `decale-dimension-fausse.xlsx` (`<dimension>` A1:E9) : grille de A1 jusqu'à la dernière ligne qui
  porte une cellule (5 colonnes, 5 lignes, comme Power Query), en-tête ligne 3, colonnes A, D, E vides (T2-32).
- A-HDR-9 : balise `<dimension>` plus petite que les cellules : `decale-dimension-courte.xlsx` (balise B3:B4,
  cellules B3:C5) : comme Power Query (mesuré : `[Data]` ne contient que B3:B4), la grille est B3:B4, en-tête
  `Code`, une ligne (oracle `decale-dimension-courte.xlsx.defaut.json`) ; signalement `outsideDimension`
  (`declaredRange` B3:B4, `cellsRange` B3:C5, `cellsOutside` 4) affiché avant l'export, écrit dans le Journal,
  avec le conseil de réenregistrer le fichier dans Excel. `decale-dimension-a1.xlsx` (balise `A1`) : Power Query
  lit la plage réelle (mesuré) ; même table que `decale.xlsx`, aucun signalement. Règle mesurée (2026-12-14) : une
  balise absente ou d'une seule cellule, quelle qu'elle soit (`A1`, `B3`, `C5`, `A1:A1`), donne la plage réelle des
  cellules ; une plage de plusieurs cellules est lue telle quelle (`decale-dimension-fausse.xlsx`, A1:E9 : la grille
  part de A1).

## Doublons (`doublons.xlsx`)

- A-DUP-1 : égalité sur les valeurs après les règles de texte et de codes, avant les conversions (T2-17) :
  ligne 3 (`Dupont ` après trim) doublon de la ligne 2, ligne 5 (6000 au format `00000` devenu `06000`)
  doublon de la ligne 4 ; `duplicatesFound` = 2, `duplicatesCreatedByCleaning` = 2 ; lignes 6 (`12,50`) et
  7 (`12,5`) gardées toutes les deux.

## CSV

- A-CSV-1 : `csv-cas-limites-*` : ligne `sep=;` reconnue et retirée ; `Café "Le Zinc"` lu avec ses
  guillemets ; champ multiligne gardé dans une cellule ; la ligne à 6 champs et la ligne à 2 champs sont des
  lignes comme les autres (champs en trop dans `Column5`, `Column6`, champs manquants vides), signalées
  `irregularRow` avec leur numéro ; conversions suspendues tant que l'utilisateur n'a pas confirmé (T2-16).
- A-CSV-2 : les trois encodages (UTF-8, UTF-8 BOM, Windows-1252) donnent les mêmes cellules.
- A-CSV-3 : `csv-virgule-en.csv` (en-US) : séparateur `,` détecté ; `"Smith, John"` et `"1,234.56"` lus comme
  un seul champ chacun ; ligne 4 signalée `irregularRow` (5 champs) ; table attendue
  `csv-virgule-en.csv.complet.json` (MM/JJ proposé, `Amount` converti, `extra` dans `Column5`), reproduite
  par le M au banc.
- A-CSV-4 : `csv-virgule-en-decale.csv` : table attendue `csv-virgule-en-decale.csv.complet.json` : « Date »
  bloquée (`234.56`), `Amount` vaut 1 en ligne 4 et l'interface montre la ligne irrégulière avant l'export.
- A-CSV-5 : `csv-utf16le-bom.txt` (format « Texte Unicode » d'Excel) : UTF-16 LE et tabulation détectés.
- A-CSV-6 : `csv-vide.csv` : message clair « fichier vide », FR et EN.
- A-CSV-7 : le M d'un CSV lit `Columns = champs + 1` et s'arrête si la colonne témoin reçoit une valeur
  (`Csv.Document` perd sans erreur un champ en trop, et ignore `ExtraValues.Error` : mesuré) (T2-33).
- A-CSV-8 : une ligne sans aucun caractère (deux fins de ligne qui se suivent, y compris en fin de fichier)
  est une ligne dont tous les champs sont vides : jamais `irregularRow`, retirée avec la règle des lignes vides.
  Mesuré : `Csv.Document` la lit comme une ligne de `""` et le M ne s'arrête pas.

## Fichiers refusés

- A-ERR-0 : entrées acceptées `.xlsx`, `.csv`, `.txt` (texte délimité) uniquement.
- A-ERR-1 : `chiffre.xlsx` (mot de passe) : message « classeur protégé par mot de passe, enregistrez-le sans
  mot de passe », pas de plantage.
- A-ERR-2 : `xlsx-tronque.xlsx`, `pas-un-classeur.xlsx`, `csv-binaire-corrompu.csv` : message d'erreur clair,
  l'application reste utilisable (un nouveau fichier peut être déposé).
- A-ERR-3 : `.xls`, `.xlsm`, `.xlsb`, `.ods` refusés avec le message « enregistrez au format .xlsx » (FR et EN).
- A-ERR-4 : au-delà des plafonds mesurés (taille, cellules, ratio de décompression), refus avec le plafond
  affiché ; bouton Annuler opérationnel pendant un traitement long.

## Journal et limites d'Excel

- A-LOG-1 : journal plafonné à la capacité d'une feuille (1 048 576 lignes) : la dernière ligne dit
  « N entrées non listées », l'interface le signale (données synthétiques générées dans le test) (T2-18).
- A-LOG-2 : cellule de plus de 32 767 caractères : export XLSX refusé avec la liste des cellules ; export CSV autorisé.

## Transverses

- A-NET-1 : aucune requête hors des GET même origine vers les fichiers du build ; `fetch` bloqué par la CSP
  `connect-src 'none'` dans la page ET dans le worker : le worker est importé avec `?worker&inline` (URL
  `blob:`, qui hérite de la CSP du document) ; E2E sur Chromium, Firefox et WebKit : `page.workers()` puis
  `worker.evaluate(() => fetch(...))` doit échouer (mesuré le 2026-12-14 dans les trois moteurs, T2-19).
- A-NET-2 : réseau coupé dès l'état prêt : dépôt, nettoyage, téléchargement XLSX, CSV et M fonctionnent.
- A-I18N-1 : interface, erreurs du worker, journal, noms de feuilles générés (`Données`/`Data`,
  `Journal`/`Log`), guide : FR et EN ; changer la langue ne change pas la locale des données.
- A-OUT-1 : le fichier exporté s'appelle `<nom>-nettoye.xlsx` (FR) ou `<name>-cleaned.xlsx` (EN) et n'écrase
  jamais l'original.
- A-OUT-2 : XLSX exporté relu par Excel réel (COM) : `ListObjects.Count` = 0 ; l'interface dit comment créer
  le tableau (Ctrl+T) (T2-25).
- A-OUT-3 : formats des cellules XLSX : une date porte le format intégré 14, une date avec heure le format
  intégré 22, qu'Excel affiche dans la langue du poste (ISO/IEC 29500-1 §18.8.30, page Microsoft Learn
  `NumberingFormat`) ; tout autre format (`hh:mm`, `[h]:mm`, `00000`...) est un format personnalisé
  d'identifiant 164 ou plus ; aucun identifiant réservé à une langue (23 à 36, 50 à 163, dont 56 et 60 à 62
  écrits au passage 1) n'apparaît dans `xl/styles.xml`. Contrôle : `scripts/compare_xlsx_export.py`.
- A-M-3 : option « pas de ligne d'en-tête » : l'export M est refusé avec un message FR et EN qui en donne la
  raison (sans en-tête, le M ne peut pas voir des colonnes permutées, A-CRM-6) ; les exports XLSX et CSV restent
  possibles. Le générateur ne modifie jamais `corps.m`.
- A-M-1 : le M généré est exactement `build-reference-m.py` appliqué aux mêmes décisions (même en-tête, même
  record, mêmes messages, même corps) ; aucune fonction sensible à la culture sans culture explicite (T2-41) ;
  aucun chemin du poste : `FilePath = "C:\Dossier\<nom du fichier>"` (FR) ou `"C:\Folder\<file name>"`
  (EN) (T2-38). Une valeur supérieure à 9 007 199 254 740 991 dans une colonne de codes arrête le script.
- A-M-2 : interface en anglais : en-tête, commentaire et messages du M en anglais ; interface en français :
  en français. Le changement de langue ne change ni `Decisions` ni le corps.
- A-LIC-1 : la porte de licences refuse toute licence MPL dans les dépendances de production (T2-26).
- A-SLUG-1 : la chaîne `excel-cleaner` n'apparaît ni dans le dépôt ni dans `dist/` (T2-21).
