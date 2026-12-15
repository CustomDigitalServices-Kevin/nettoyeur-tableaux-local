let
    // Nettoyeur de tableaux local : script Power Query pour « export-crm-fictif.xlsx ».
    // Ce script rejoue les décisions prises sur ce fichier. À l'actualisation, il s'arrête avec un
    // message si le fichier ne correspond plus à ces décisions : en-tête différent, colonne supprimée
    // comme vide qui contient une valeur, valeur non convertible, ligne avec trop de champs.
    // Remplacez le chemin ci-dessous par celui de votre fichier.
    FilePath = "C:\Dossier\export-crm-fictif.xlsx",
    Decisions = [
        Source = "xlsx",
        Sheet = "Export CRM",
        Delimiter = null,
        Encoding = null,
        FieldCount = null,
        RowsBeforeHeader = 2,
        OriginalHeader = {" Code client", "Nom  ", "Code postal", "Ville", "Date de création", "Date relance", "Montant HT", "SIRET", "Téléphone", null, "Email", "Code client"},
        ColumnNames = {"Code client", "Nom", "Code postal", "Ville", "Date de création", "Date relance", "Montant HT", "SIRET", "Téléphone", "Column10", "Email", "Code client_1"},
        TrimEdges = true,
        ReplaceLineBreaks = true,
        CollapseSpaces = true,
        Codes = {[Column = "Code postal", Width = 5], [Column = "SIRET", Width = null]},
        RemoveEmptyRows = true,
        EmptyColumns = {"Column10"},
        RemoveDuplicates = true,
        Culture = "fr-FR",
        Numbers = {[Column = "Montant HT", Culture = "fr-FR"]},
        Dates = {[Column = "Date de création", Order = "DMY", Separator = "/"], [Column = "Date relance", Order = "DMY", Separator = "/"]},
        Types = {[Column = "Code client", Type = "text"], [Column = "Nom", Type = "text"], [Column = "Code postal", Type = "text"], [Column = "Ville", Type = "text"], [Column = "Date de création", Type = "date"], [Column = "Date relance", Type = "date"], [Column = "Montant HT", Type = "number"], [Column = "SIRET", Type = "text"], [Column = "Téléphone", Type = "text"], [Column = "Email", Type = "text"], [Column = "Code client_1", Type = "text"]}
    ],
    // ---- Ne modifiez rien sous cette ligne : ces étapes appliquent les décisions ci-dessus. ----
    Messages = [
        Reason = "Nettoyeur de tableaux",
        Empty = "(vide)",
        UnknownCellError = (p0 as text) as text => "Erreur de cellule non reconnue : " & p0,
        SheetNotFound = (p0 as text) as text => "Feuille « " & p0 & " » introuvable dans le fichier.",
        TooManyFields = (p0 as text, p1 as text) as text => "La ligne " & p0 & " du fichier a plus de " & p1 & " champs. Relancez le nettoyage sur ce fichier.",
        HeaderMissing = "Le fichier ne contient plus la ligne d'en-tête.",
        HeaderChanged = (p0 as text, p1 as text) as text => "La ligne d'en-tête a changé. Attendu : " & p0 & ". Lu : " & p1 & ". Relancez le nettoyage sur ce fichier.",
        NotAnInteger = (p0 as text, p1 as text) as text => "Colonne « " & p0 & " » : « " & p1 & " » n'est pas un code entier. Relancez le nettoyage sur ce fichier.",
        CodeTooLarge = (p0 as text, p1 as text) as text => "Colonne « " & p0 & " » : « " & p1 & " » dépasse 9 007 199 254 740 991 et ne peut pas être réécrit en code exact. Relancez le nettoyage sur ce fichier.",
        EmptyColumnFilled = (p0 as text) as text => "La colonne « " & p0 & " » était vide et contient maintenant une valeur. Relancez le nettoyage sur ce fichier.",
        NotANumber = (p0 as text, p1 as text, p2 as text) as text => "Colonne « " & p0 & " », ligne " & p1 & " des données : « " & p2 & " » n'est pas un nombre. Relancez le nettoyage sur ce fichier.",
        NotADate = (p0 as text, p1 as text, p2 as text) as text => "Colonne « " & p0 & " », ligne " & p1 & " des données : « " & p2 & " » n'est pas une date au format choisi. Relancez le nettoyage sur ce fichier.",
        LeadingZeros = (p0 as text) as text => "La colonne « " & p0 & " » contient des zéros initiaux. Choisissez son type dans le nettoyeur.",
        AmbiguousDuplicates = "La colonne mélange des heures, des durées ou des nombres. Power Query risque de supprimer des lignes distinctes. Désactivez le dédoublonnage pour les conserver.",
        UnknownType = (p0 as text) as text => "Type inconnu : " & p0
    ],
    Stop = (message as text) => error Error.Record(Messages[Reason], message),
    ShowValue = (v) as text => if v = null then Messages[Empty] else Text.From(v, Decisions[Culture]),
    ShowList = (values as list) as text => Text.Combine(List.Transform(values, ShowValue), " | "),
    ErrorCodes = {"#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#GETTING_DATA", "#SPILL!", "#CALC!", "#FIELD!", "#BLOCKED!", "#CONNECT!", "#BUSY!", "#UNKNOWN!"},
    ErrorCode = (message as text) => let found = List.Select(ErrorCodes, (k) => Text.Contains(message, k)) in if List.IsEmpty(found) then Stop(Messages[UnknownCellError](message)) else found{0},
    Raw =
        if Decisions[Source] = "xlsx" then
            let
                Sheets = Table.SelectRows(Excel.Workbook(File.Contents(FilePath), null, true), each [Kind] = "Sheet" and [Item] = Decisions[Sheet])
            in
                if Table.IsEmpty(Sheets) then Stop(Messages[SheetNotFound](Decisions[Sheet])) else Sheets{0}[Data]
        else
            let
                Bytes = Binary.Buffer(File.Contents(FilePath)),
                Content = Text.TrimStart(Text.FromBinary(Bytes, Decisions[Encoding]), {"#(FEFF)"}),
                State = (quoted, start, fields, width) => [Quoted = quoted, AtStart = start, Fields = fields, Width = width],
                Initial = State(false, true, 1, Decisions[FieldCount] + 1),
                // Only a field-start quote opens a quoted field. A doubled quote closes and immediately reopens it.
                Count = (state, ch) =>
                    if ch = """" and (state[Quoted] or state[AtStart]) then
                        State(not state[Quoted], state[Quoted], state[Fields], state[Width])
                    else if state[Quoted] then state
                    else if ch = Decisions[Delimiter] then
                        let n = state[Fields] + 1 in State(false, true, n, List.Max({state[Width], n}))
                    else if ch = "#(cr)" or ch = "#(lf)" then State(false, true, 1, state[Width])
                    else if state[AtStart] then State(false, false, state[Fields], state[Width])
                    else state,
                Lines = Text.Split(Text.Replace(Content, "#(cr)", "#(lf)"), "#(lf)"),
                FieldCounts = List.Transform(Lines, (l) => Text.Length(l) - Text.Length(Text.Replace(l, Decisions[Delimiter], "")) + 1),
                Width = if Text.Contains(Content, """") then List.Accumulate(Text.ToList(Content), Initial, Count)[Width]
                    else List.Max(FieldCounts & {Initial[Width]})
            in
                Csv.Document(Bytes, [Delimiter = Decisions[Delimiter], Columns = Width, Encoding = Decisions[Encoding], QuoteStyle = QuoteStyle.Csv]),
    WithoutSentinel =
        if Decisions[Source] = "xlsx" then Raw
        else
            let
                Surplus = List.Skip(Table.ColumnNames(Raw), Decisions[FieldCount]),
                Extra = List.PositionOf(Table.TransformRows(Table.Skip(Raw, Decisions[RowsBeforeHeader]), (row) => List.MatchesAny(Record.FieldValues(Record.SelectFields(row, Surplus)), (v) => v <> null and v <> "")), true)
            in
                if Extra >= 0 then Stop(Messages[TooManyFields](Text.From(Extra + Decisions[RowsBeforeHeader] + 1, "en-US"), Text.From(Decisions[FieldCount], "en-US")))
                else Table.RemoveColumns(Raw, Surplus),
    ErrorsAsText =
        if Decisions[Source] = "xlsx" then
            let
                Names = Table.ColumnNames(WithoutSentinel),
                Read = (row as record, c as text) => let x = try Record.Field(row, c) in if x[HasError] then ErrorCode(x[Error][Message]) else x[Value]
            in
                Table.FromRecords(Table.TransformRows(WithoutSentinel, (row) => Record.FromList(List.Transform(Names, (c) => Read(row, c)), Names)), Names)
        else WithoutSentinel,
    FromHeader = Table.Skip(ErrorsAsText, Decisions[RowsBeforeHeader]),
    Header = if Table.IsEmpty(FromHeader) then Stop(Messages[HeaderMissing]) else Record.FieldValues(FromHeader{0}),
    Data = Table.Skip(FromHeader, 1),
    Renamed =
        if Header = Decisions[OriginalHeader] then Table.RenameColumns(Data, List.Zip({Table.ColumnNames(Data), Decisions[ColumnNames]}))
        else Stop(Messages[HeaderChanged](ShowList(Decisions[OriginalHeader]), ShowList(Header))),
    Invisible = {"#(200B)", "#(2060)", "#(FEFF)", "#(00AD)"},
    Blanks = {" ", "#(0009)", "#(000A)", "#(000B)", "#(000C)", "#(000D)", "#(0085)", "#(00A0)", "#(1680)", "#(2000)", "#(2001)", "#(2002)", "#(2003)", "#(2004)", "#(2005)", "#(2006)", "#(2007)", "#(2008)", "#(2009)", "#(200A)", "#(2028)", "#(2029)", "#(202F)", "#(205F)", "#(3000)", "#(200C)", "#(200D)"},
    Separators = {" ", "#(00A0)", "#(202F)"},
    Pairs = List.Combine(List.Transform(Separators, (a) => List.Transform(Separators, (b) => a & b))),
    Collapse = (t as text) as text => let r = List.Accumulate(Pairs, t, (s, p) => Text.Replace(s, p, " ")) in if r = t then t else @Collapse(r),
    LineBreaks = (t as text) as text => Text.Replace(Text.Replace(Text.Replace(t, "#(cr,lf)", " "), "#(lf)", " "), "#(cr)", " "),
    Clean = (v) =>
        if v is text then
            let
                a = if Decisions[TrimEdges] then Text.Trim(Text.Remove(v, Invisible), Blanks) else v,
                b = if Decisions[ReplaceLineBreaks] then LineBreaks(a) else a,
                c = if Decisions[CollapseSpaces] then Collapse(b) else b
            in
                if c = "" then null else c
        else v,
    Cleaned = Table.TransformColumns(Renamed, List.Transform(Table.ColumnNames(Renamed), (c) => {c, Clean})),
    Codes = Table.TransformColumns(Cleaned, List.Transform(Decisions[Codes], (k) => {k[Column], (v) =>
        if v is number then
            if v < 0 or Number.Round(v, 0) <> v then Stop(Messages[NotAnInteger](k[Column], ShowValue(v)))
            else if v > 9007199254740991 then Stop(Messages[CodeTooLarge](k[Column], Number.ToText(v, "0", "en-US")))
            else if k[Width] = null then Number.ToText(v, "0", "en-US")
            else Text.PadStart(Number.ToText(v, "0", "en-US"), k[Width], "0")
        else v})),
    NonEmptyRows = if Decisions[RemoveEmptyRows] then Table.SelectRows(Codes, each List.NonNullCount(Record.FieldValues(_)) > 0) else Codes,
    WithoutEmptyColumns =
        let
            Filled = List.Select(Decisions[EmptyColumns], (c) => List.NonNullCount(Table.Column(NonEmptyRows, c)) > 0)
        in
            if List.IsEmpty(Filled) then Table.RemoveColumns(NonEmptyRows, Decisions[EmptyColumns])
            else Stop(Messages[EmptyColumnFilled](Filled{0})),
    Distinct = if not Decisions[RemoveDuplicates] then WithoutEmptyColumns else
        let
            Buffered = Table.Buffer(WithoutEmptyColumns),
            Unique = Table.Distinct(Buffered),
            NumericRows = (t) => Table.RowCount(Table.SelectRows(t, each List.MatchesAny(Record.FieldValues(_), (v) => v is number)))
        in
            if Decisions[AmbiguousDuplicates]? = true and NumericRows(Unique) < NumericRows(Buffered)
            then Stop(Messages[AmbiguousDuplicates])
            else Unique,
    French = Decisions[Culture] = "fr-FR",
    RoundedTime = (v, format as text) as record =>
        let
            Twelve = Text.EndsWith(format, " AM/PM"),
            mask = Text.Replace(format, " AM/PM", ""),
            Days = if v is date then 0 else if v is datetime or v is time then Number.From(Time.From(v)) else Number.From(v),
            Places = if Text.Contains(mask, ".") then Text.Length(Text.AfterDelimiter(mask, ".")) else 0,
            Scale = Number.Power(10, Places),
            Seconds = Text.Contains(mask, "s"),
            Ticks = Number.Round(Number.Abs(Days) * (if Seconds then 86400 * Scale else 86400000), 0, RoundingMode.AwayFromZero),
            Total = if Seconds then Number.IntegerDivide(Ticks, Scale) else Number.IntegerDivide(Ticks, 60000) * 60,
            Part = (unit, divisor, cycle) => if not Text.Contains(mask, unit) then null else
                let n = Number.IntegerDivide(Total, divisor) in Number.ToText(if Text.Contains(mask, "[" & unit & "]") then n else Number.Mod(n, cycle), "00", "en-US"),
            Hour = Number.Mod(Number.IntegerDivide(Total, 3600), 24),
            Hours = if Twelve then Number.ToText(Number.Mod(Hour + 11, 12) + 1, if Text.Contains(mask, "hh") then "00" else "0", "en-US") else Part("h", 3600, 24),
            Suffix = if not Twelve then "" else if Hour < 12 then " AM" else " PM",
            Fraction = if Places = 0 then "" else (if French then "," else ".") & Number.ToText(Number.Mod(Ticks, Scale), Text.Repeat("0", Places), "en-US"),
            Clock = (if Days < 0 then "-" else "") & Text.Combine({Hours, Part("m", 60, 60), Part("s", 1, 60)}, ":") & Fraction & Suffix
        in
            [Clock = Clock, Carry = Number.IntegerDivide(Total, 86400)],
    Formats = Record.FieldOrDefault(Decisions, "ColumnFormats", {}),
    Rendered = Table.TransformColumns(Distinct, List.Transform(Formats, (k) =>
        let
            mask = k[Mask],
            Render = (v) =>
                if v = null or v is text then v
                else if Text.StartsWith(mask, "0") then Number.ToText(v, mask, "en-US")
                else if Text.Contains(mask, "MM") then
                    let
                        Parts = Text.Split(mask, " "),
                        TimeValue = if v is number then Number.Mod(v, 1) else v,
                        TimeParts = if List.Count(Parts) = 1 then [Clock = "", Carry = 0] else RoundedTime(TimeValue, Text.AfterDelimiter(mask, " ")),
                        Day = Date.ToText(Date.AddDays(Date.From(v), TimeParts[Carry]), [Format = Parts{0}, Culture = Decisions[Culture]])
                    in
                        if List.Count(Parts) = 1 then Day else Day & " " & TimeParts[Clock]
                else RoundedTime(v, mask)[Clock]
        in
            {k[Column], Render})),
    Digits = (x as text) as logical => x <> "" and Text.Remove(x, {"0".."9"}) = "",
    LeadingZeros = (v) => v is text and ValidNumber(v, Decisions[Culture]) and
        (let
            d = Text.Remove(v, Thousands(Decisions[Culture])),
            unsigned = if Text.StartsWith(d, "-") then Text.Middle(d, 1) else d
        in
            Text.StartsWith(unsigned, "0") and Text.Length(unsigned) > 1 and Digits(Text.Middle(unsigned, 1, 1))),
    Groups = (whole as text, thousands as list) as logical =>
        let g = Text.SplitAny(whole, Text.Combine(thousands)) in
            if List.Count(g) = 1 then Digits(g{0})
            else Digits(g{0}) and Text.Length(g{0}) <= 3 and List.AllTrue(List.Transform(List.Skip(g, 1), (x) => Digits(x) and Text.Length(x) = 3)),
    Thousands = (culture as text) as list => if culture = "fr-FR" then Separators else {","},
    ValidNumber = (t as text, culture as text) as logical =>
        let
            s = if Text.StartsWith(t, "-") then Text.Middle(t, 1) else t,
            parts = Text.Split(s, if culture = "fr-FR" then "," else ".")
        in
            List.Count(parts) <= 2 and Groups(parts{0}, Thousands(culture)) and (List.Count(parts) = 1 or Digits(parts{1})),
    FirstInvalid = (values as list, valid as function) as number => List.PositionOf(List.Transform(values, (v) => v = null or valid(v)), false),
    Numbers = List.Accumulate(Decisions[Numbers], Rendered, (t, k) =>
        let
            Values = Table.Column(t, k[Column]),
            i = FirstInvalid(Values, (v) => v is number or (v is text and ValidNumber(v, k[Culture])))
        in
            if i >= 0 then Stop(Messages[NotANumber](k[Column], Text.From(i + 1, "en-US"), ShowValue(Values{i})))
            else if k[AllowLeadingZeros]? <> true and List.MatchesAny(Values, LeadingZeros) then Stop(Messages[LeadingZeros](k[Column]))
            else Table.TransformColumns(t, {{k[Column], (v) => if v is text then Number.From(Text.Remove(v, Thousands(k[Culture])), k[Culture]) else v}})),
    DateFormat = (order as text, sep as text) as text =>
        if order = "DMY" then "d" & sep & "M" & sep & "yyyy" else if order = "MDY" then "M" & sep & "d" & sep & "yyyy" else "yyyy" & sep & "M" & sep & "d",
    ValidDate = (t as text, order as text, sep as text) as logical =>
        let
            p = Text.Split(t, sep),
            year = if order = "YMD" then 0 else 2
        in
            List.Count(p) = 3 and List.AllTrue(List.Transform(p, Digits))
                and Text.Length(p{year}) = 4
                and List.AllTrue(List.Transform(List.RemoveItems({0, 1, 2}, {year}), (j) => Text.Length(p{j}) <= 2))
                and not (try Date.FromText(t, [Format = DateFormat(order, sep), Culture = "fr-FR"]))[HasError],
    Dates = List.Accumulate(Decisions[Dates], Numbers, (t, k) =>
        let
            Values = Table.Column(t, k[Column]),
            i = FirstInvalid(Values, (v) => v is date or (v is text and ValidDate(v, k[Order], k[Separator])))
        in
            if i >= 0 then Stop(Messages[NotADate](k[Column], Text.From(i + 1, "en-US"), ShowValue(Values{i})))
            else Table.TransformColumns(t, {{k[Column], (v) => if v is text then Date.FromText(v, [Format = DateFormat(k[Order], k[Separator]), Culture = "fr-FR"]) else v}})),
    TypeOf = (name as text) as type =>
        if name = "text" then type text else if name = "number" then type number else if name = "date" then type date
        else if name = "datetime" then type datetime else if name = "logical" then type logical else Stop(Messages[UnknownType](name)),
    AsText = (v) =>
        if v is logical then (if French then (if v then "VRAI" else "FAUX") else (if v then "TRUE" else "FALSE"))
        else if v is date or v is datetime then
            let
                Day = Date.ToText(Date.From(v), [Format = if French then "dd/MM/yyyy" else "MM/dd/yyyy", Culture = Decisions[Culture]]),
                Clock = if v is date then "" else Time.ToText(Time.From(v), [Format = "HH:mm:ss.fff", Culture = "en-US"]),
                Short = if Text.EndsWith(Clock, ":00.000") then Text.Start(Clock, 5) else if Text.EndsWith(Clock, ".000") then Text.Start(Clock, 8) else Clock
            in
                Day & (if Short = "" then "" else " " & (if French then Text.Replace(Short, ".", ",") else Short))
        else v,
    TextColumns = List.Transform(List.Select(Decisions[Types], (k) => k[Type] = "text"), (k) => k[Column]),
    TextValues = if Decisions[Source] = "xlsx" then Table.TransformColumns(Dates, List.Transform(TextColumns, (c) => {c, AsText})) else Dates,
    NativeNumbers = List.Transform(List.Select(Decisions[Types], (k) => k[Type] = "number" and k[AllowLeadingZeros]? <> true), (k) => k[Column]),
    CheckedNumbers = if Decisions[Source] = "xlsx" then Table.TransformColumns(TextValues, List.Transform(NativeNumbers, (c) => {c, (v) => if LeadingZeros(v) then Stop(Messages[LeadingZeros](c)) else v})) else TextValues,
    Result = Table.TransformColumnTypes(CheckedNumbers, List.Transform(Decisions[Types], (k) => {k[Column], TypeOf(k[Type])}), Decisions[Culture])
in
    Result
