# Nettoyer un export avant import

[English](guide-en.md) · [Installation](../README.md)

## 1. Ouvrir une copie

Attendez « Prêt hors ligne ». Déposez le fichier ou choisissez « Parcourir mes fichiers ».
Pour tester sans données personnelles, utilisez l'exemple fictif. La page ouverte peut alors
fonctionner sans connexion. Le fichier reste dans le navigateur. Annuler arrête le traitement et
réinitialise la session. Seule la langue de l'interface est mémorisée.

Les formats acceptés sont XLSX, CSV et TXT délimité. Avec un ancien classeur ou un classeur protégé,
enregistrez une copie en XLSX sans mot de passe. Si la limite indiquée est dépassée, divisez la source
en fichiers plus petits en conservant les en-têtes.

## 2. Contrôler la source

- Choisissez la feuille utile. Les cellules fusionnées n'ont de valeur que dans la première case.
- Vérifiez la ligne d'en-tête dans l'aperçu. Les lignes précédentes sont ignorées.
  Sans en-tête, les colonnes s'appellent `Column1`, `Column2`, etc. Les noms identiques reçoivent un suffixe.
- Choisissez la locale des données. En français, `1 250,50` représente mille deux cent cinquante et demi.
  Changer la langue des boutons ne modifie pas cette locale.
- Pour un CSV ou un TXT, vérifiez l'encodage et le séparateur. Si Windows-1252 est proposé,
  contrôlez les accents et les `?`. Un caractère perdu à l'enregistrement ne peut pas être reconstitué.
  Les champs supplémentaires restent visibles. Vérifiez les lignes irrégulières avant de confirmer
  les conversions. Si une virgule a décalé des champs, corrigez le fichier source et rouvrez-le.

## 3. Choisir les règles

Gardez la protection des codes pour conserver les zéros de `01000`. Un nom évocateur seul déclenche
une suggestion. Sélectionnez le verrou texte pour traiter une colonne d'entiers comme des identifiants.
Les nombres qu'Excel a déjà arrondis au-delà de 15 chiffres significatifs ne peuvent pas être réparés.

Activez au besoin la réduction des espaces, le remplacement des sauts de ligne et l'harmonisation des
en-têtes. Les doublons sont comparés après le nettoyage des textes et des codes, avant les conversions.
La première occurrence est conservée lorsque vous retirez les doublons.

Pour l'exemple, activez les conversions de nombres et de dates. Choisissez JJ/MM/AAAA pour que
`03/04/2025` devienne le 3 avril. Une valeur invalide bloque la conversion de toute sa colonne.
Une année à deux chiffres reste du texte.

## 4. Comparer les résultats

Parcourez les pages avant et après. Les compteurs décrivent chaque étape, y compris les changements
sur une ligne supprimée ensuite. Inspectez les cellules surlignées, les lignes masquées et les totaux
probables. Ces deux derniers signalements ne retirent aucune ligne à eux seuls.

## 5. Choisir le téléchargement

### XLSX recommandé

La feuille Données contient les valeurs, dont les résultats mémorisés des formules.
Les autres feuilles, la mise en forme d'origine et les formules ne sont pas reprises. Une formule sans
résultat demande confirmation avant un export avec une case vide. Une cellule dépassant 32 767 caractères
bloque le XLSX. Le Journal facultatif indique le nombre d'entrées omises s'il dépasse 1 048 576 lignes.
Pour Power Apps, ouvrez le classeur et insérez un tableau avec Ctrl+T.

Si le fichier déclare une plage plus petite que les cellules renseignées, l'aperçu indique les
deux plages et le nombre de cellules exclues. Réenregistrez le fichier dans Excel et vérifiez la
plage avant l'import. Un texte proche de 32 767 caractères peut aussi dépasser la limite après
échappement XLSX. Le message indique les adresses dans la source.

### CSV

Le fichier est en UTF-8 avec BOM. Le CSV ne porte pas les types. Excel peut interpréter
`+33612345678` comme un nombre. Laissez « Protéger les formules » coché pour préfixer les textes
à risque avec une apostrophe. Dans la mesure en français, Excel 365 affichait cette apostrophe et
remplaçait `＝` par `?` lors du réenregistrement en ANSI. Un CSV réenregistré par Excel peut donc perdre
des caractères. OWASP juge le préfixe non fiable après réenregistrement. Préférez le XLSX, où les
textes ne deviennent jamais des formules.

La protection s'applique aussi après une virgule ou un point-virgule dans une cellule, même si
vous avez choisi un autre séparateur. Les cellules protégées sont indiquées avant le téléchargement
et dans le Journal du XLSX.

### Power Query M

Ouvrez une requête vide, collez le script dans l'éditeur avancé et remplacez
`FilePath` par le chemin du fichier d'origine. Le script vérifie la structure et les conversions
à chaque actualisation. En cas d'arrêt, vérifiez la cause indiquée et régénérez le script si la
structure a changé. La série 60 devient le 1er mars 1900 dans Power Query, les heures seules prennent
la date du 31 décembre 1899 et les largeurs de codes mélangées ne sont pas reproduites. Comparez alors
les valeurs avec le XLSX avant l'import.

### Vérifier chaque nouvel export avec Power Query

Le script M compare les valeurs d'origine des en-têtes. Si une valeur numérique est inférieure à
0,0001 en valeur absolue (hors zéro) ou atteint 10^21, Power Query peut écrire le nom de la colonne
différemment. Utilisez des en-têtes en texte si leur orthographe doit rester identique. Sans ligne
d'en-tête, seuls les exports XLSX et CSV sont proposés, car le script ne pourrait pas détecter une
permutation de colonnes.

Le nettoyeur laisse une colonne en texte si la conversion d'un montant change sa valeur décimale.
Le script M réutilise les choix du fichier initial. Si une nouvelle valeur très précise apparaît le
mois suivant dans une colonne déjà convertie, `Number.From` peut l'arrondir sans avertissement.
Repassez le fichier dans le nettoyeur avant l'actualisation pour contrôler ces montants.
