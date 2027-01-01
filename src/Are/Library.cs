using System.Text.Json;

namespace Are;

internal sealed record Preferences(bool Onboarded = false, string Theme = "system");

internal sealed class Library
{
    public readonly string Root;
    string Studies => Path.Combine(Root, "studies");
    string RulesFile => Path.Combine(Root, "rules.json");
    string Settings => Path.Combine(Root, "preferences.json");
    public Library(string? folder = null)
    {
        Root = Path.GetFullPath(folder ?? Environment.GetEnvironmentVariable("ARE_HOME") ??
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AdaptiveReplication", "Library"));
        if (!OperatingSystem.IsWindows() && !Directory.Exists(Root))
            Directory.CreateDirectory(Root, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        Directory.CreateDirectory(Studies);
    }
    public string Dir(string study) => Path.Combine(Studies, Data.CheckId(study, "study"));
    public string StudyFile(string study) => Path.Combine(Dir(study), "study.json");
    string Runs(string study) => Path.Combine(Dir(study), "runs");
    public string Inputs(string study) => Path.Combine(Dir(study), "files");
    public string PaperText(string study)
    {
        var s = Study(study);
        var text = Repository.ReadFile(Path.Combine(Dir(study), "text.txt"));
        if (s.TextHash != null && Data.Sha(text) != s.TextHash || Data.Sha(Repository.ReadFile(Path.Combine(Dir(study), Repository.SafeName(s.Paper)))) != s.PaperHash)
            throw new UserError("The stored paper or its preview changed. Import the study again.", "integrity");
        return Data.Utf8.GetString(text);
    }
    public Preferences Preferences() => File.Exists(Settings) ? Data.Read<Preferences>(Settings) : new();
    public Preferences ChangePreferences(Request r)
    {
        using var write = Lock();
        var p = Preferences();
        if (r.Theme is not (null or "dark" or "light" or "system"))
            throw new UserError("Choose system, light or dark.");
        p = p with
        {
            Theme = r.Theme ?? p.Theme,
            Onboarded = r.Onboarded ?? p.Onboarded
        };
        Data.Save(Settings, p, true);
        return p;
    }
    public FileStream Lock()
    {
        try
        {
            return new FileStream(Path.Combine(Root, "library.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException) { throw new UserError("Another process is saving a change. Try again.", "busy"); }
    }
    public Study Study(string? id)
    {
        string path = StudyFile(Data.CheckId(id, "study"));
        if (!File.Exists(path))
            throw new UserError("That study is not in this library.", "not_found");
        var s = Data.Read<Study>(path);
        if (s.Id != id || s.Snapshot != Data.Hash(new
        {
            paper = s.PaperHash,
            files = s.Files
        }))
            throw new UserError("The study manifest changed. Import the original package again.", "integrity");
        return s;
    }
    public IEnumerable<Study> All()
    {
        foreach (var dir in Directory.EnumerateDirectories(Studies))
            if (File.Exists(Path.Combine(dir, "study.json")))
                yield return Study(Path.GetFileName(dir));
    }
    public string Locate(Study study, string path)
    {
        var f = study.Files.FirstOrDefault(x => x.Path == path) ?? throw new UserError("Select a file from the manifest.");
        return Path.Combine(Inputs(study.Id), Repository.SafeName(f.Path));
    }
    public string ReadSource(Study s, string file)
    {
        if (file.EndsWith(".whl", StringComparison.OrdinalIgnoreCase))
            throw new UserError("A binary package has no text preview.");
        var bytes = Repository.ReadFile(Locate(s, file));
        if (Data.Sha(bytes) != s.Files.Single(x => x.Path == file).Sha256)
            throw new UserError("The stored file no longer matches this study. Import it again before review.", "integrity");
        return Data.Limit(Data.Utf8.GetString(bytes), 240000);
    }
    public Study Plan(Request r)
    {
        using var write = Lock();
        var s = Study(r.Study);
        var entry = r.Entry ?? s.Entry;
        Repository.RequireEntry(s.Files, entry);
        var claims = r.NewClaims() ?? s.Claims;
        if (claims.Length == 0)
            throw new UserError("Choose at least one value to compare.");
        var revised = entry != s.Entry || !claims.SequenceEqual(s.Claims);
        var changed = s with
        {
            Entry = entry,
            Claims = claims,
            Test = r.Test ?? s.Test,
            PlanRevision = s.PlanRevision + (revised ? 1 : 0)
        };
        Data.Save(StudyFile(s.Id), changed, true);
        return changed;
    }
    public void Stage(Study s, string folder)
    {
        var paper = Path.Combine(Dir(s.Id), Repository.SafeName(s.Paper));
        if (Data.Sha(Repository.ReadFile(paper)) != s.PaperHash)
            throw new UserError("The paper has changed. Import a new study to continue.", "integrity");
        foreach (var f in s.Files)
        {
            byte[] data = Repository.ReadFile(Locate(s, f.Path));
            if (Data.Sha(data) != f.Sha256)
                throw new UserError($"The original file {f.Path} changed. Import a new study to continue.", "integrity");
            var dest = Path.Combine(folder, Repository.SafeName(f.Path));
            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            using var outFile = new FileStream(dest, FileMode.CreateNew);
            outFile.Write(data);
        }
    }
    public Attempt Get(Study s, string? run = null)
    {
        run ??= Rows(s).FirstOrDefault()?.Id ?? throw new UserError("Run the study first.", "not_found");
        var a = ReadAttempt(s, run);
        Attempt? baseline = null;
        if (a.Variation != null)
        {
            if (a.Parent == null || a.Parent == a.Id)
                throw new UserError("The saved baseline is missing or invalid.", "integrity");
            baseline = ReadAttempt(s, a.Parent);
            Verification.CheckSaved(baseline, null);
        }
        Verification.CheckSaved(a, baseline);
        return a;
    }
    Attempt ReadAttempt(Study s, string run)
    {
        string path = Path.Combine(Runs(s.Id), Data.CheckId(run, "run") + ".json");
        if (!File.Exists(path))
            throw new UserError("That run is not in this study.", "not_found");
        var a = Data.Read<Attempt>(path);
        if (a.Id != run || a.StudyId != s.Id || a.Snapshot != s.Snapshot)
            throw new UserError("The run and study are inconsistent.", "integrity");
        return a;
    }
    public Attempt[] Trace(Study s, Attempt a)
    {
        var trace = new List<Attempt> { a };
        while (a.Parent is string id)
        {
            if (trace.Count > 16 || trace.Any(x => x.Id == id))
                throw new UserError("Invalid run ancestry.", "integrity");
            trace.Add(a = Get(s, id));
        }
        trace.Reverse();
        return trace.ToArray();
    }
    public void Record(Study study, Attempt a)
    {
        string dir = Runs(study.Id);
        Data.Save(Path.Combine(dir, a.Id + ".json"), a);
        var row = new AttemptRow(a.Id, study.Id, study.Title, a.Created, a.Kind, a.Status, a.Summary, a.Execution.Milliseconds, a.Parent, a.ReplayOf, a.RuleId);
        Data.Save(Path.Combine(dir, a.Id + ".index"), row);
    }
    public AttemptRow[] Rows(Study s) => !Directory.Exists(Runs(s.Id)) ? [] : Directory.EnumerateFiles(Runs(s.Id), "*.index")
        .Select(Data.Read<AttemptRow>).OrderByDescending(r => r.Created).ToArray();
    public StudySummary[] List() => All().Select(s =>
    {
        var rows = Rows(s);
        var last = rows.FirstOrDefault();
        return new StudySummary(s.Id, s.Title, s.Kind, s.Example, s.Entry, s.Created, last?.Id, last?.Status, rows.Length, last?.Created ?? s.Created);
    }).OrderByDescending(s => s.Updated).ToArray();

    public Lesson[] Rules() => File.Exists(RulesFile) ? Data.Read<Lesson[]>(RulesFile) : [];
    (Fix Edit, Asset Target) ReviewedPath(Study study, Attempt a)
    {
        if (a.Status != "matched" || a.Applied is not { Kind: "path" } edit || a.Parent == null ||
            a.Variation != null || a.RuleId != null || a.ReplayOf != null || a.Kind != "repair" ||
            Get(study, a.Parent) is not { Status: "blocked", Suggestion: { } proposal } || proposal != edit)
            throw new UserError("Only a manually reviewed path repair with a verified match can teach a rule.");
        var target = study.Files.SingleOrDefault(x => x.Path == edit.After);
        if (target == null || Data.Sha(Repository.ReadFile(Locate(study, target.Path))) != target.Sha256)
            throw new UserError("The reviewed data file changed. Review the original package again.", "integrity");
        return (edit, target);
    }

    public Lesson Learn(Study study, Attempt a, bool approve)
    {
        if (!approve)
            throw new UserError("Confirm that a person checked this repair and its source. Use --approve to record it.");
        using var write = Lock();
        var (edit, target) = ReviewedPath(study, a);
        var all = Rules().ToList();
        var rule = all.FirstOrDefault(r => r.From == edit.From && r.To == edit.To && r.Kind == edit.Kind)
            ?? new Lesson(Data.Id(), "path", edit.From, edit.To, false, []);
        if (rule.Reviews.Any(r => r.Snapshot == study.Snapshot || r.TargetHash == target.Sha256))
            throw new UserError("This package or dataset already supports the rule. Review a different example.");
        var review = new Review(study.Id, a.Id, study.Snapshot, a.InputHash, target.Sha256, DateTimeOffset.UtcNow);
        all.Remove(rule);
        rule = rule with
        {
            Reviews = [.. rule.Reviews, review]
        };
        all.Add(rule);
        Data.Save(RulesFile, all.ToArray(), true);
        return rule;
    }
    // Missing or stale examples must never authorize an automatic repair.
    // Keep the blocked run inspectable, including the option to review it manually.
    bool HasSupport(Lesson rule)
    {
        if (rule.Kind != "path" || rule.Reviews is not { Length: >= 2 })
            return false;
        var snapshots = new HashSet<string>(StringComparer.Ordinal);
        var targets = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            foreach (var review in rule.Reviews)
            {
                if (review == null || !snapshots.Add(review.Snapshot) || !targets.Add(review.TargetHash))
                    return false;
                var s = Study(review.Study);
                var a = Get(s, review.Run);
                var (edit, target) = ReviewedPath(s, a);
                if (a.InputHash != review.Input || edit.From != rule.From || edit.To != rule.To ||
                    s.Snapshot != review.Snapshot || target.Sha256 != review.TargetHash)
                    return false;
            }
            return true;
        }
        catch (Exception ex) when (ex is UserError or IOException or UnauthorizedAccessException or JsonException or System.Text.DecoderFallbackException)
        {
            return false;
        }
    }

    public Lesson Toggle(string? id, bool active)
    {
        using var write = Lock();
        var rules = Rules();
        int i = Array.FindIndex(rules, r => r.Id == id);
        if (i < 0)
            throw new UserError("Choose a rule from the list.");
        var row = rules[i];
        if (active)
        {
            if (row.Reviews.Length < 2)
                throw new UserError("Review successful repairs on two different datasets before activation.");
            if (rules.Any(r => r.Active && r.From == row.From && r.Id != id))
                throw new UserError("Disable the competing rule for this folder first.");
            if (!HasSupport(row))
                throw new UserError("The rule needs distinct, unchanged supporting examples. Review the rule again.", "integrity");
        }
        rules[i] = row with
        {
            Active = active
        };
        Data.Save(RulesFile, rules, true);
        return rules[i];
    }
    public Lesson? Applicable(Fix? fix)
    {
        if (fix?.Kind != "path")
            return null;
        var candidates = Rules().Where(r => r.Active && r.From == fix.From).Take(2).ToArray();
        return candidates is [var rule] && rule.To == fix.To && HasSupport(rule) ? rule : null;
    }
}
