using System.Globalization;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Are;

internal sealed class UserError(string message, string code = "invalid_input") : Exception(message)
{
    public string Code { get; } = code;
}

internal static class Data
{
    public const string Version = "0.1.1";
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        NumberHandling = JsonNumberHandling.Strict,
        MaxDepth = 42,
        AllowDuplicateProperties = false,
        Converters = { new ExactDecimalConverter() }
    };
    public static readonly JsonSerializerOptions Pretty = new(Json) { WriteIndented = true };
    public static readonly UTF8Encoding Utf8 = new(false, true);
    public static string Id() => Guid.NewGuid().ToString("N")[..16];
    public static string Sha(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    public static string Hash<T>(T obj) => Sha(JsonSerializer.SerializeToUtf8Bytes(obj, Json));
    public static T Decode<T>(string content) =>
        JsonSerializer.Deserialize<T>(content, Json) ?? throw new UserError("Expected a JSON object.");
    public static T Read<T>(string path) => Decode<T>(File.ReadAllText(path, Utf8));
    public static void Save<T>(string path, T obj, bool replace = false)
    {
        var folder = Path.GetDirectoryName(path)!;
        Directory.CreateDirectory(folder);
        var tmp = Path.Combine(folder, ".tmp-" + Id());
        try
        {
            using (var stream = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                JsonSerializer.Serialize(stream, obj, Pretty);
            File.Move(tmp, path, replace);
        }
        finally { if (File.Exists(tmp)) File.Delete(tmp); }
    }
    public static string Require(string? value, string name, int max = 512)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > max || value.Any(char.IsControl))
            throw new UserError($"Enter a valid {name} (up to {max} characters).");
        return value.Trim();
    }
    public static string CheckId(string? id, string kind)
    {
        if (id == null || !Regex.IsMatch(id, @"\A[a-f0-9]{16}\z"))
            throw new UserError($"Select a valid {kind} ID.");
        return id;
    }
    public static string Limit(string text, int size) => text.Length <= size ? text : text[..size] + "…";
    public static string Format(decimal n) => n.ToString("0.############################", CultureInfo.InvariantCulture);
    // Decimal subtraction can lose a low-order digit even when both operands fit.
    // Compare integer coefficients at one scale before accepting a difference.
    public static decimal Difference(decimal current, decimal reference)
    {
        decimal result = current - reference;
        int scale = Math.Max(current.Scale, reference.Scale);
        static BigInteger Aligned(decimal value, int scale)
        {
            var bits = decimal.GetBits(value);
            BigInteger coefficient = (uint)bits[0] + ((BigInteger)(uint)bits[1] << 32) + ((BigInteger)(uint)bits[2] << 64);
            return (bits[3] < 0 ? -coefficient : coefficient) * BigInteger.Pow(10, scale - value.Scale);
        }
        if (Aligned(current, scale) - Aligned(reference, scale) != Aligned(result, scale))
            throw new OverflowException("An exact difference cannot be represented.");
        return result;
    }
    public static bool TryNumber(string s, out decimal n)
    {
        n = 0m;
        if (s.Length > 256 || !decimal.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out n))
            return false;
        // TryParse can silently round a long mantissa or a number below 1e-28.
        // Only accept numbers whose significant digits survive an exact round trip.
        static string Significant(string text) => text.Trim().TrimStart('+', '-').Replace(".", "").Trim('0');
        return Significant(s.Split('e', 'E')[0]) == Significant(Format(n));
    }
}

internal sealed class ExactDecimalConverter : JsonConverter<decimal>
{
    public override decimal Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        // JSON clients can send decimal text to avoid a binary floating point round trip.
        if (reader.TokenType == JsonTokenType.String)
        {
            if (Data.TryNumber(reader.GetString()!, out var exact))
                return exact;
            throw new UserError("Enter a finite number within the exact decimal range.");
        }
        if (reader.TokenType != JsonTokenType.Number)
            throw new JsonException("Expected a decimal number.");
        using var token = JsonDocument.ParseValue(ref reader);
        if (!Data.TryNumber(token.RootElement.GetRawText(), out var number))
            throw new UserError("The number exceeds the exact decimal range. Choose a shorter decimal or rescale the measurement.");
        return number;
    }
    public override void Write(Utf8JsonWriter writer, decimal value, JsonSerializerOptions options) => writer.WriteNumberValue(value);
}

internal sealed record Claim(string Key, [property: JsonRequired] decimal Expected, string Locator, string? Label = null,
    int? Digits = null, decimal? Tolerance = null, string? Unit = null)
{
    public void Validate()
    {
        if (Key == null || !Regex.IsMatch(Key, @"\A[A-Za-z_][A-Za-z0-9_.-]{0,79}\z"))
            throw new UserError("A metric key must start with a letter or underscore and contain no spaces.");
        Data.Require(Locator, "paper locator", 180);
        if (Digits is < 0 or > 15 || Tolerance is < 0 || (Digits.HasValue && Tolerance.HasValue))
            throw new UserError("Choose 0–15 decimal places or a non-negative absolute tolerance.");
        if (Digits is int places && decimal.Round(Expected, places, MidpointRounding.ToEven) != Expected)
            throw new UserError("The reported value has more decimal places than the comparison rule.");
        if (Label != null)
            Data.Require(Label, "metric label", 100);
        if (Unit != null)
            Data.Require(Unit, "unit", 36);
    }
    public string ExpectedText => Digits is int places
        ? Expected.ToString("F" + places, CultureInfo.InvariantCulture) : Data.Format(Expected);
    public string? ToleranceText => Tolerance is decimal n ? Data.Format(n) : null;
    public string Rule => Digits is int d ? $"Round to {d} decimal place{(d == 1 ? "" : "s")} (ties to even)"
        : Tolerance is > 0 ? $"Absolute difference ≤ {Data.Format(Tolerance.Value)}" : "Exact";
}

internal sealed record Variation(string File, string Mode, string? Column = null, int? Row = null, string? Value = null);
internal sealed record Candidate(string Location, string Excerpt, string Number);
internal sealed record Asset(string Path, long Bytes, string Sha256);
internal sealed record Example(string Title, string Kind, string Citation, string Entry, Claim[] Claims,
    Variation? Test, string? SourceUrl = null, string? Repository = null);
internal sealed record Study(string Id, DateTimeOffset Created, string Title, string Kind, string? Citation,
    string? SourceUrl, string? Repository, string? Example, string Paper, string PaperHash, string Entry,
    Claim[] Claims, Variation? Test, Asset[] Files, string Snapshot, int Excluded, string[] Warnings, int PlanRevision = 0, string? TextHash = null);
internal sealed record StudySummary(string Id, string Title, string Kind, string? Example, string Entry,
    DateTimeOffset Created, string? Latest, string? Status, int Runs, DateTimeOffset Updated);
internal sealed record Reading(string Key, decimal? Observed, decimal? Difference, bool? Matched, string? Note)
{
    // A desktop JavaScript number cannot represent all decimal values accepted by the CLI.
    public string? Raw => Observed.HasValue ? Data.Format(Observed.Value) : null;
    public string? RawDelta => Difference.HasValue ? Data.Format(Difference.Value) : null;
}
internal sealed record Fix(string Kind, string Before, string After, string From, string To, string Reason);
internal sealed record Execution(int ExitCode, string Stdout, string Stderr, string? Error, bool Limited, long Milliseconds);
internal sealed record Attempt(string Id, string StudyId, DateTimeOffset Created, string Snapshot,
    string Entry, Claim[] Claims, string Kind, string Status, string Summary, Execution Execution,
    Reading[] Readings, Dictionary<string, decimal> Values, Fix? Suggestion, Fix? Applied, string? Parent,
    string? ReplayOf, string? RuleId, Variation? Variation, string? Change, string InputHash,
    string EngineVersion, int Timeout, string Runtime = "CPython 3.15.3 / WASI / Wasmtime 51.0.2", int PlanRevision = 0,
    string? ChangedFileSha256 = null, string? BaselineSha256 = null)
{
    // Preserve the original recipe format so 0.1.0 runs remain replayable.
    public static string Fingerprint(string snapshot, string entry, Claim[] claims, Fix? fix, Variation? variation, string? changedHash) =>
        Data.Hash(new
        {
            snapshot,
            entry,
            claims = claims.Select(c => new { c.Key, c.Expected, c.Locator, c.Label, c.Digits, c.Tolerance, c.Unit, c.Rule }),
            fix,
            variation,
            changedHash
        });

    public string BaselineFingerprint() => Data.Hash(new { Id, InputHash, Status, Readings, Execution.Stdout });
}
internal sealed record AttemptRow(string Id, string StudyId, string Title, DateTimeOffset Created, string Kind,
    string Status, string Summary, long Milliseconds, string? Parent, string? ReplayOf, string? RuleId);
internal sealed record Review(string Study, string Run, string Snapshot, string Input, string TargetHash, DateTimeOffset Time);
internal sealed record Lesson(string Id, string Kind, string From, string To, bool Active, Review[] Reviews);

internal sealed class Request
{
    public string Command { get; set; } = "";
    public string? Study
    {
        get; set;
    }
    public string? Run
    {
        get; set;
    }
    public string? Example
    {
        get; set;
    }
    public string? Folder
    {
        get; set;
    }
    public string? Zip
    {
        get; set;
    }
    public string? Github
    {
        get; set;
    }
    public string? Commit
    {
        get; set;
    }
    public string? Paper
    {
        get; set;
    }
    public string? Citation
    {
        get; set;
    }
    public string? Query
    {
        get; set;
    }
    public string? Title
    {
        get; set;
    }
    public string? Entry
    {
        get; set;
    }
    public string? File
    {
        get; set;
    }
    public string? Metric
    {
        get; set;
    }
    public string? Label
    {
        get; set;
    }
    public string? Unit
    {
        get; set;
    }
    public decimal? Expected
    {
        get; set;
    }
    public int? Digits
    {
        get; set;
    }
    public decimal? Tolerance
    {
        get; set;
    }
    public string? Locator
    {
        get; set;
    }
    public Claim[]? Claims
    {
        get; set;
    }
    public string? Mode
    {
        get; set;
    }
    public string? Column
    {
        get; set;
    }
    public int? Row
    {
        get; set;
    }
    public string? Value
    {
        get; set;
    }
    public Variation? Test
    {
        get; set;
    }
    public int? Timeout
    {
        get; set;
    }
    public bool Reuse
    {
        get; set;
    }
    public string? Rule
    {
        get; set;
    }
    public bool Approve
    {
        get; set;
    }
    public string? Out
    {
        get; set;
    }
    public string? Provider
    {
        get; set;
    }
    public string? ApiKey
    {
        get; set;
    }
    public string? ChatModel
    {
        get; set;
    }
    public string? DecisionModel
    {
        get; set;
    }
    public string? VoiceModel
    {
        get; set;
    }
    public string? Question
    {
        get; set;
    }
    public Models.ChatTurn[]? Conversation
    {
        get; set;
    }
    public bool Online
    {
        get; set;
    }
    public string? Theme
    {
        get; set;
    }
    public bool? Onboarded
    {
        get; set;
    }

    public Claim[]? NewClaims()
    {
        var rows = Claims;
        if (Metric != null || Expected != null || Digits != null || Tolerance != null || Locator != null || Label != null || Unit != null)
        {
            if (rows != null)
                throw new UserError("Supply a list of claims or one metric, not both.");
            rows = [new(Data.Require(Metric, "metric"), Expected ?? throw new UserError("Enter the reported value."),
                Data.Require(Locator, "location in the paper"), Label, Digits, Tolerance, Unit)];
        }
        if (rows == null)
            return null;
        if (rows.Length is < 1 or > 32 || rows.Any(row => row is null))
            throw new UserError("Set between 1 and 32 numerical checks.");
        foreach (var row in rows)
            row.Validate();
        if (rows.Select(r => r.Key).Distinct().Count() != rows.Length)
            throw new UserError("Each metric needs a unique key.");
        return rows;
    }
}
