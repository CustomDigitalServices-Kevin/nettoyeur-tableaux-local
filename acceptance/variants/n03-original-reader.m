    Raw =
        if Decisions[Source] = "xlsx" then
            let
                Sheets = Table.SelectRows(Excel.Workbook(File.Contents(FilePath), null, true), each [Kind] = "Sheet" and [Item] = Decisions[Sheet])
            in
                if Table.IsEmpty(Sheets) then Stop(Messages[SheetNotFound](Decisions[Sheet])) else Sheets{0}[Data]
        else
            Csv.Document(File.Contents(FilePath), [Delimiter = Decisions[Delimiter], Columns = Decisions[FieldCount] + 1, Encoding = Decisions[Encoding], QuoteStyle = QuoteStyle.Csv]),
    WithoutSentinel =
        if Decisions[Source] = "xlsx" then Raw
        else
            let
                Sentinel = "Column" & Text.From(Decisions[FieldCount] + 1, "en-US"),
                Extra = List.PositionOf(List.Transform(Table.Column(Raw, Sentinel), (v) => v <> null and v <> ""), true)
            in
                if Extra >= 0 then Stop(Messages[TooManyFields](Text.From(Extra + 1, "en-US"), Text.From(Decisions[FieldCount], "en-US")))
                else Table.RemoveColumns(Raw, {Sentinel}),
