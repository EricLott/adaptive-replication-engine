using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Are;

internal static class Prepare
{
    static string PythonString(string s) => JsonSerializer.Serialize(s);
    static string[] Notebook(string source)
    {
        using var doc = JsonDocument.Parse(source);
        if (!doc.RootElement.TryGetProperty("cells", out var cells) || cells.ValueKind != JsonValueKind.Array)
            throw new UserError("Use a Jupyter v4 notebook with Python code cells.");
        List<string> code = [];
        foreach (var c in cells.EnumerateArray())
        {
            if (c.GetProperty("cell_type").GetString() != "code")
                continue;
            var src = c.GetProperty("source");
            var text = src.ValueKind == JsonValueKind.Array ? string.Concat(src.EnumerateArray().Select(x => x.GetString())) : src.GetString() ?? "";
            if (Regex.IsMatch(text, @"(?m)^[ \t]*[!%]"))
                throw new UserError("This notebook uses IPython magic or shell commands. Export a plain Python script to run offline.");
            if (!string.IsNullOrWhiteSpace(text))
                code.Add(text);
        }
        if (code.Count == 0)
            throw new UserError("This notebook has no Python code cells.");
        return code.ToArray();
    }
    static string[] Code(string folder, string entry)
    {
        string src = File.ReadAllText(Path.Combine(folder, Repository.SafeName(entry)), Data.Utf8);
        return entry.EndsWith(".ipynb", StringComparison.OrdinalIgnoreCase) ? Notebook(src) : [src];
    }

    public static string Stage(string folder, string entry, Fix? edit)
    {
        var cells = Code(folder, entry);
        if (edit?.Kind == "path")
        {
            string[] quotes = ["\"", "'"];
            int count = 0;
            for (int i = 0; i < cells.Length; i++)
                foreach (var q in quotes)
                {
                    string token = q + edit.Before + q;
                    if (!cells[i].Contains(token, StringComparison.Ordinal))
                        continue;
                    count += cells[i].Split(token).Length - 1;
                    cells[i] = cells[i].Replace(token, q + edit.After + q, StringComparison.Ordinal);
                }
            if (count != 1)
                throw new UserError("Cannot apply the path repair to exactly one literal. Review the source.");
        }
        string script = entry;
        if (entry.EndsWith(".ipynb", StringComparison.OrdinalIgnoreCase))
        {
            script = "are_internal_notebook.py";
            // Each cell is compiled separately and executed in the same, fresh Python namespace.
            var lines = cells.Select((cell, i) => $"exec(compile({PythonString(cell)}, '<code cell {i + 1}>', 'exec', dont_inherit=True))");
            File.WriteAllText(Path.Combine(folder, script), string.Join('\n', lines) + "\n");
        }
        else if (edit?.Kind == "path")
            File.WriteAllText(Path.Combine(folder, entry), cells[0]);

        if (edit?.Kind is "module" or "wheel")
        {
            string moduleRoot = Repository.SafeName(edit.After);
            if (edit.Kind == "wheel")
            {
                using var wheel = ZipFile.OpenRead(Path.Combine(folder, moduleRoot));
                moduleRoot = "are_internal_lib";
                int files = 0;
                long bytes = 0;
                foreach (var item in wheel.Entries)
                {
                    if (item.FullName.EndsWith('/'))
                        continue;
                    string name = Repository.SafeName(item.FullName);
                    if (name.EndsWith(".pth", StringComparison.OrdinalIgnoreCase) ||
                        ((item.ExternalAttributes >> 16) & 0xf000) == 0xa000 || ++files > 1000 ||
                        (bytes += item.Length) > 16 * 1024 * 1024)
                        throw new UserError("This wheel contains unsupported entries or exceeds 16 MiB.");
                    string dest = Path.Combine(folder, moduleRoot, name);
                    Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
                    item.ExtractToFile(dest, false);
                }
            }
            string bootstrap = "import sys, runpy\n" +
                $"sys.path[:0] = [{PythonString(moduleRoot)}, {PythonString(Path.GetDirectoryName(script)?.Replace('\\', '/') ?? "")}]\n" +
                $"runpy.run_path({PythonString(script)}, run_name='__main__')\n";
            script = "are_internal_start.py";
            File.WriteAllText(Path.Combine(folder, script), bootstrap);
        }
        return script;
    }
    public static Fix? Diagnose(string folder, string entry, Asset[] files, string error)
    {
        string last = error.Trim().Split('\n').LastOrDefault()?.Trim() ?? "";
        var missing = Regex.Match(last, "^(?:FileNotFoundError|PermissionError|NotADirectoryError|OSError): .*: ['\"]([^'\"]{1,200})['\"]$");
        if (missing.Success)
        {
            string old = missing.Groups[1].Value;
            if (!Regex.IsMatch(old, @"\A[a-zA-Z0-9/._ -]+\z"))
                return null;
            string name = old.Split('/').Last();
            var candidates = files.Where(f => f.Path.Split('/').Last() == name).ToArray();
            if (candidates.Length != 1 || candidates[0].Path == old ||
               !Regex.IsMatch(candidates[0].Path, @"\A[a-zA-Z0-9/._ -]+\z") ||
               Path.GetExtension(name) is not (".csv" or ".tsv" or ".dat" or ".json" or ".txt" or ".jsonl"))
                return null;
            string path = candidates[0].Path;
            var cells = Code(folder, entry);
            if (cells.Sum(c => c.Split('"' + old + '"').Length + c.Split("'" + old + "'").Length - 2) != 1)
                return null;
            string from = old[..^name.Length];
            string to = path[..^name.Length];
            return new("path", old, path, from, to, $"The program could not open {name}. There is one file with that name in the package.");
        }
        // CPython 3.15 adds a standard advisory when site initialization is disabled (-S).
        var module = Regex.Match(last, @"\AModuleNotFoundError: No module named '([a-zA-Z_][a-zA-Z0-9_]*)'(?:\. Site initialization is disabled, [^\r\n]{1,240})?\z");
        if (!module.Success)
            return null;
        string key = module.Groups[1].Value;
        string[] endings = ["/" + key + ".py", "/" + key + "/__init__.py"];
        List<Fix> fixes = [];
        foreach (var file in files)
        {
            string? end = endings.FirstOrDefault(s => file.Path.EndsWith(s, StringComparison.Ordinal));
            if (end != null)
            {
                string parent = file.Path[..^end.Length];
                fixes.Add(new("module", key, parent, key, parent, $"Python could not import {key}. A local module is available under {parent}."));
            }
            if (Regex.IsMatch(Path.GetFileName(file.Path), @"\A" + Regex.Escape(key) + @"-[0-9][\w.]*-(?:py3|py2\.py3)-none-any\.whl\z", RegexOptions.IgnoreCase))
                fixes.Add(new("wheel", key, file.Path, key, file.Path, $"The package includes a Python wheel for {key}. Review its version before using it."));
        }
        return fixes.Count == 1 ? fixes[0] : null;
    }
}
