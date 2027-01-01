using System.IO.Compression;
using System.Text.RegularExpressions;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

namespace Are;

internal sealed class Repository
{
    internal static readonly string[] Examples = ["scores", "debt", "django"];
    const int MaxBytes = 48 << 20, MaxFile = 16 << 20, MaxFiles = 1500;
    static readonly HashSet<string> Types = new(StringComparer.OrdinalIgnoreCase)
    {
        ".py", ".ipynb", ".csv", ".tsv", ".txt", ".md", ".json", ".jsonl", ".dat", ".ini", ".toml", ".yaml", ".yml", ".whl"
    };
    static readonly HashSet<string> Ignored = new(StringComparer.OrdinalIgnoreCase)
    {
        ".git",".venv","venv","env","__pycache__","node_modules","bin","obj","dist","build","__MACOSX",
        "credentials.json","secrets.json","service-account.json","key.json","id_rsa"
    };
    readonly string root;
    readonly Dictionary<string, Asset> assets = new(StringComparer.OrdinalIgnoreCase);
    int total, excluded;
    Repository(string location) => root = location;

    public static string SafeName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 240 || name.Contains('\\') ||
            name.Split('/').Any(p => p is "" or "." or ".." || p.EndsWith('.') || p.EndsWith(' ') ||
                p.IndexOfAny([':', '*', '?', '"', '<', '>', '|']) >= 0 || p.Any(char.IsControl) ||
                Regex.IsMatch(p, @"^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(\.|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)))
            throw new UserError("Use ordinary relative paths inside the study. Links, device names and traversal are unsupported.");
        return name;
    }
    static bool Skip(string part) => part.StartsWith('.') || Ignored.Contains(part);
    static bool IsLink(string path) => (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;
    static void RequireLocal(string path)
    {
        if (path.StartsWith(@"\\") || path.StartsWith("//") || Path.GetFullPath(path).StartsWith(@"\\"))
            throw new UserError("Choose a local copy of the package.");
        if (IsLink(path))
            throw new UserError("Import a regular folder or file. Symbolic links are excluded.");
    }

    static byte[] Bounded(Stream stream, int maximum)
    {
        using var buffer = new MemoryStream();
        var bytes = new byte[81920];
        int n;
        while ((n = stream.Read(bytes)) > 0)
        {
            if (buffer.Length + n > maximum)
                throw new UserError("The study exceeds the supported size limit.");
            buffer.Write(bytes, 0, n);
        }
        return buffer.ToArray();
    }
    internal static byte[] ReadFile(string path)
    {
        RequireLocal(path);
        using var stream = File.OpenRead(path);
        return Bounded(stream, MaxFile);
    }
    void Add(string path, Stream stream)
    {
        if (!Types.Contains(Path.GetExtension(path)) || path.Split('/').Any(Skip))
        {
            excluded++;
            return;
        }
        if (assets.Count >= MaxFiles)
            throw new UserError("Use a package with at most 1,500 supported files.");
        if (path.StartsWith("are_internal_", StringComparison.OrdinalIgnoreCase))
            throw new UserError("Names beginning with are_internal_ are reserved for the notebook runner.");
        byte[] bytes = Bounded(stream, Math.Min(MaxFile, MaxBytes - total));
        total += bytes.Length;
        if (!assets.TryAdd(path, new(path, bytes.Length, Data.Sha(bytes))))
            throw new UserError("Two file names differ only in case or appear twice. Rename one before importing.");
        var full = Path.Combine(root, path);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        using var output = new FileStream(full, FileMode.CreateNew);
        output.Write(bytes);
    }
    void Folder(string directory, string prefix = "")
    {
        foreach (var file in Directory.EnumerateFileSystemEntries(directory))
        {
            var name = Path.GetFileName(file);
            if (Skip(name) || IsLink(file))
            {
                excluded++;
                continue;
            }
            string rel = SafeName(prefix + name);
            if (Directory.Exists(file))
            {
                Folder(file, rel + "/");
                continue;
            }
            if (!Types.Contains(Path.GetExtension(name)))
            {
                excluded++;
                continue;
            }
            using var stream = File.OpenRead(file);
            Add(rel, stream);
        }
    }
    void Archive(Stream data)
    {
        using var archive = new ZipArchive(data, ZipArchiveMode.Read);
        if (archive.Entries.Count > 5000)
            throw new UserError("Too many entries in the ZIP file.");
        var files = archive.Entries.Where(e => !e.FullName.EndsWith('/')).ToArray();
        var top = files.Select(e => e.FullName.Split('/')[0]).Distinct().ToArray();
        string prefix = top.Length == 1 && files.All(f => f.FullName.Contains('/')) ? top[0] + "/" : "";
        foreach (var item in files)
        {
            if (((item.ExternalAttributes >> 16) & 0xf000) == 0xa000)
                throw new UserError("ZIP links are not supported.");
            string path = SafeName(item.FullName)[prefix.Length..];
            using var stream = item.Open();
            Add(SafeName(path), stream);
        }
    }
    static async Task<Stream> GitHubAsync(string repository, string? commit, CancellationToken ct)
    {
        if (!Regex.IsMatch(repository, @"\A[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\z", RegexOptions.CultureInvariant) ||
            repository.Split('/').Any(n => n is "." or "..") ||
            !Regex.IsMatch(commit ?? "", @"\A[0-9a-fA-F]{40}\z"))
            throw new UserError("Use owner/repository and the full 40-character public commit ID.");
        using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(45), MaxResponseContentBufferSize = MaxBytes };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("AdaptiveReplicationEngine/0.1");
        var url = $"https://codeload.github.com/{repository}/zip/{commit}";
        using var response = await http.GetAsync(url, ct);
        if (!response.IsSuccessStatusCode)
            throw new UserError($"GitHub returned {(int)response.StatusCode}. Check the public repository and commit.");
        return new MemoryStream(await response.Content.ReadAsByteArrayAsync(ct));
    }

    public static async Task<Study> Import(string home, Request r, CancellationToken ct)
    {
        Example? spec = null;
        if (r.Example != null)
        {
            if (!Examples.Contains(r.Example, StringComparer.Ordinal))
                throw new UserError("Choose an installed example from " + string.Join(", ", Examples) + ".");
            string sample = Path.Combine(AppContext.BaseDirectory, "examples", r.Example);
            spec = Data.Read<Example>(Path.Combine(sample, "example.json"));
            r.Folder = Path.Combine(sample, "files");
            r.Paper = Path.Combine(sample, "paper.txt");
        }
        if (new[] { r.Folder, r.Zip, r.Github }.Count(v => v != null) != 1)
            throw new UserError("Select a study folder, ZIP archive or pinned GitHub repository.");
        string paper = Data.Require(r.Paper, "local paper path", 1024);
        string ext = Path.GetExtension(paper).ToLowerInvariant();
        if (ext is not (".pdf" or ".md" or ".txt"))
            throw new UserError("Choose a PDF, TXT or Markdown paper.");
        var source = ReadFile(paper);
        if (source.Length == 0)
            throw new UserError("The paper is empty.");
        string id = Data.Id(), dir = Path.Combine(home, "studies", id);
        var loader = new Repository(Path.Combine(dir, "files"));
        if (r.Folder != null)
        {
            if (!Directory.Exists(r.Folder))
                throw new UserError("The selected study folder does not exist.");
            RequireLocal(r.Folder);
            var input = Path.TrimEndingDirectorySeparator(Path.GetFullPath(r.Folder)) + Path.DirectorySeparatorChar;
            if ((Path.GetFullPath(home) + Path.DirectorySeparatorChar).StartsWith(input, StringComparison.OrdinalIgnoreCase))
                throw new UserError("Choose only the study folder, outside the engine’s data directory.");
        }
        Directory.CreateDirectory(loader.root);
        try
        {
            if (r.Folder != null)
                loader.Folder(Path.GetFullPath(r.Folder));
            else if (r.Zip != null)
            {
                RequireLocal(r.Zip);
                using var zip = File.OpenRead(r.Zip);
                if (zip.Length > MaxBytes)
                    throw new UserError("Choose a ZIP file no larger than 48 MiB.");
                loader.Archive(zip);
            }
            else
            {
                using var archive = await GitHubAsync(r.Github!, r.Commit, ct);
                loader.Archive(archive);
            }
            var files = loader.assets.Values.OrderBy(a => a.Path, StringComparer.Ordinal).ToArray();
            var scripts = files.Where(f => IsScript(f.Path)).ToArray();
            if (scripts.Length == 0)
                throw new UserError("No Python script or notebook found. Choose a folder with .py or .ipynb files.");
            string entry = spec?.Entry ?? r.Entry ?? scripts.OrderBy(a => a.Path.Count(c => c == '/')).ThenByDescending(a => a.Path.EndsWith(".ipynb")).First().Path;
            RequireEntry(files, entry);
            List<string> warnings = [];
            if (scripts.Length > 1 && r.Entry == null && spec == null)
                warnings.Add("Several scripts found. Confirm the entry file before running.");
            if (files.Any(a => a.Path.EndsWith("requirements.txt")))
                warnings.Add("This runner uses the Python standard library and local files. It cannot install network packages.");
            string sourceName = "paper" + ext;
            File.WriteAllBytes(Path.Combine(dir, sourceName), source);
            var text = ExtractText(source, ext, warnings);
            File.WriteAllText(Path.Combine(dir, "text.txt"), text);
            string? repo = spec?.Repository ?? (r.Github == null ? null : $"https://github.com/{r.Github}/tree/{r.Commit}");
            var proposed = spec?.Claims ?? r.NewClaims() ?? [];
            foreach (var claim in proposed)
                claim.Validate();
            string title = spec?.Title ?? Data.Require(r.Title ?? Path.GetFileNameWithoutExtension(paper), "study title", 150);
            var study = new Study(id, DateTimeOffset.UtcNow, title, spec?.Kind ?? "Imported study", spec?.Citation ?? r.Citation, spec?.SourceUrl,
                repo, r.Example, sourceName, Data.Sha(source), entry, proposed, spec?.Test ?? r.Test, files,
                Data.Hash(new
                {
                    paper = Data.Sha(source),
                    files
                }), loader.excluded, warnings.ToArray(), TextHash: Data.Sha(Data.Utf8.GetBytes(text)));
            Data.Save(Path.Combine(dir, "study.json"), study);
            return study;
        }
        catch { if (Directory.Exists(dir)) Directory.Delete(dir, true); throw; }
    }
    public static bool IsScript(string name) => Path.GetExtension(name).ToLowerInvariant() is ".py" or ".ipynb";
    public static void RequireEntry(Asset[] files, string path)
    {
        if (!IsScript(path) || !files.Any(a => a.Path == path))
            throw new UserError("Choose an imported .py or .ipynb entry. File names are case-sensitive.");
    }
    static string ExtractText(byte[] bytes, string ext, List<string> warnings)
    {
        if (ext != ".pdf")
            return Data.Limit(Data.Utf8.GetString(bytes).TrimStart('\ufeff'), 400000);
        try
        {
            using var doc = PdfDocument.Open(bytes);
            var pages = new List<string>();
            int used = 0;
            for (int i = 1; i <= Math.Min(doc.NumberOfPages, 80); i++)
            {
                var page = ContentOrderTextExtractor.GetText(doc.GetPage(i));
                used += page.Length;
                pages.Add(page);
                if (used > 400000)
                    break;
            }
            if (doc.NumberOfPages > pages.Count || used > 400000)
                warnings.Add("Only the first 80 pages or 400,000 characters are available for preview.");
            if (pages.All(string.IsNullOrWhiteSpace))
                warnings.Add("No selectable text. Check the original PDF and enter the claim manually.");
            return Data.Limit(string.Join('\f', pages), 400000);
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            warnings.Add("Could not extract text. Check the original PDF and enter the claim manually.");
            return "";
        }
    }
    // Search before truncating the suggestion list. A result table may be on the last page.
    public static Candidate[] Discover(string text, string? query = null)
    {
        query = query?.Trim();
        if (query?.Length > 180)
            throw new UserError("Use up to 180 characters to search the paper.");
        var matches = Candidates(text);
        if (!string.IsNullOrEmpty(query))
            matches = matches.Where(x => x.Excerpt.Contains(query, StringComparison.OrdinalIgnoreCase)
                || x.Location.Contains(query, StringComparison.OrdinalIgnoreCase));
        static int Priority(Candidate c)
        {
            int score = c.Excerpt.Contains(c.Number + "%") ? 4 : 0;
            if (c.Number.Contains('.'))
                score += 2;
            if (c.Excerpt.Contains("overall", StringComparison.OrdinalIgnoreCase)
                || c.Excerpt.Contains("mean", StringComparison.OrdinalIgnoreCase)
                || c.Excerpt.Contains("precision", StringComparison.OrdinalIgnoreCase)
                || c.Excerpt.Contains("table", StringComparison.OrdinalIgnoreCase))
                score += 3;
            return score;
        }
        return matches.OrderByDescending(c => c.Number == query).ThenByDescending(Priority).Take(150).ToArray();
    }

    public static IEnumerable<Candidate> Candidates(string text)
    {
        int page = 0;
        foreach (string part in text.Split('\f'))
        {
            page++;
            int line = 0;
            foreach (string raw in part.Split('\n'))
            {
                line++;
                string full = raw.Trim();
                if (full.Length == 0)
                    continue;
                foreach (Match m in Regex.Matches(full, @"(?<![\w.,])[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?![\w,]|\.\d)"))
                {
                    if (!Data.TryNumber(m.Value, out _))
                        continue;
                    int start = full.Length <= 270 ? 0 : Math.Max(0, m.Index - 104);
                    string excerpt = (start == 0 ? "" : "…") + Data.Limit(full.AsSpan(start, Math.Min(271, full.Length - start)).ToString(), 270);
                    yield return new($"Page {page}, line {line}", excerpt, m.Value);
                }
            }
        }
    }
}
