using System.Text;

namespace Are;

internal static class Sensitivity
{
    sealed record Field(int Start, int Length, string Content);
    sealed record Row(int Start, int End, Field[] Fields);
    // Retain byte-equivalent line endings, quoting and other cells for a one-edit intervention.
    static List<Row> Parse(string input, char delimiter)
    {
        List<Row> rows = [];
        List<Field> fields = [];
        int row = 0, pos = 0, count = 0;
        while (pos < input.Length)
        {
            int start = pos;
            string value;
            if (input[pos] == '"')
            {
                pos++;
                bool closed = false;
                var v = new StringBuilder();
                while (pos < input.Length)
                {
                    char ch = input[pos++];
                    if (ch != '"')
                        v.Append(ch);
                    else if (pos < input.Length && input[pos] == '"')
                    {
                        v.Append('"');
                        pos++;
                    }
                    else
                    {
                        closed = true;
                        break;
                    }
                }
                if (!closed)
                    throw new UserError("Unclosed quote in CSV data.");
                value = v.ToString();
            }
            else
            {
                while (pos < input.Length && input[pos] != delimiter && input[pos] is not ('\r' or '\n'))
                    pos++;
                value = input[start..pos];
            }
            fields.Add(new(start, pos - start, value));
            if (++count > 500000)
                throw new UserError("Choose a CSV with fewer than 500,000 fields.");
            if (pos < input.Length && input[pos] == delimiter)
            {
                pos++;
                if (pos < input.Length)
                    continue;
                fields.Add(new(pos, 0, ""));
            }
            if (pos < input.Length && input[pos] is not ('\r' or '\n'))
                throw new UserError("Unexpected text after a quoted CSV value.");
            if (pos < input.Length && input[pos] == '\r')
                pos++;
            if (pos < input.Length && input[pos] == '\n')
                pos++;
            rows.Add(new(row, pos, fields.ToArray()));
            row = pos;
            fields.Clear();
        }
        if (rows.Count < 2 || rows.Any(r => r.Fields.Length != rows[0].Fields.Length))
            throw new UserError("Use a table with a header, at least one record and consistent columns.");
        return rows;
    }
    public static (string Description, string Digest) Apply(string root, Asset[] files, Variation v)
    {
        string name = Repository.SafeName(v.File);
        if (!files.Any(f => f.Path == name) || Path.GetExtension(name).ToLowerInvariant() is not (".csv" or ".tsv"))
            throw new UserError("Select an imported CSV or TSV file.");
        string path = Path.Combine(root, name);
        var input = Data.Utf8.GetString(File.ReadAllBytes(path));
        string bom = input.StartsWith('\ufeff') ? "\ufeff" : "";
        input = input[bom.Length..];
        char delim = name.EndsWith(".tsv", StringComparison.OrdinalIgnoreCase) ? '\t' : ',';
        var rows = Parse(input, delim);
        var keys = rows[0].Fields;
        int c = Array.FindIndex(keys, f => f.Content == v.Column);
        if (v.Mode != "drop-row" && (c < 0 || keys.Count(f => f.Content == v.Column) != 1))
            throw new UserError("Use an existing, unique column name from the first row.");
        int index = v.Row ?? 0;
        if (v.Mode is "drop-max" or "drop-min")
        {
            decimal? best = null;
            bool ties = false;
            for (int i = 1; i < rows.Count; i++)
            {
                if (!Data.TryNumber(rows[i].Fields[c].Content, out decimal n))
                    throw new UserError("The selected column must contain only numbers.");
                if (!best.HasValue || (v.Mode == "drop-max" ? n > best : n < best))
                {
                    best = n;
                    index = i;
                    ties = false;
                }
                else if (n == best)
                    ties = true;
            }
            if (ties)
                throw new UserError("More than one row has this value. Choose a specific row to omit.");
        }
        if (index < 1 || index >= rows.Count)
            throw new UserError($"Enter a data row from 1 to {rows.Count - 1}. The header does not count.");
        var r = rows[index];
        string modified, description;
        if (v.Mode == "replace")
        {
            var field = r.Fields[c];
            string next = Data.Require(v.Value, "replacement value", 256);
            if (next == field.Content)
                throw new UserError("Choose a value different from the original.");
            string escaped = next.Contains(delim) || next.Contains('"') ? '"' + next.Replace("\"", "\"\"") + '"' : next;
            modified = input.Remove(field.Start, field.Length).Insert(field.Start, escaped);
            description = $"Changed {v.Column} in row {index} from {Data.Limit(field.Content, 60)} to {next}.";
        }
        else if (v.Mode is "drop-row" or "drop-max" or "drop-min")
        {
            if (rows.Count == 2)
                throw new UserError("Cannot omit the only data row. Change one of its values instead.");
            modified = input.Remove(r.Start, r.End - r.Start);
            description = v.Mode == "drop-row" ? $"Omitted data row {index}." : $"Omitted row {index} with {v.Column} = {r.Fields[c].Content}.";
        }
        else
            throw new UserError("Choose drop-max, drop-min, drop-row or replace.");
        byte[] output = Data.Utf8.GetBytes(bom + modified);
        File.WriteAllBytes(path, output);
        return (description, Data.Sha(output));
    }
}
