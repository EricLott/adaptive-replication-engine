using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Are.Models;

internal sealed record ModelStatus(
    string Provider, bool Configured, bool HasGeminiKey, bool HasAntigravity,
    string ChatModel, string DecisionModel, string VoiceModel, bool VoiceAvailable, string KeySource);

// The settings file is private to the host account. Never put it in a study, export or report.
internal sealed class ModelSettings
{
    public const string AgentDefault = "antigravity-default";
    public string Provider { get; init; } = "offline";
    public string ChatModel { get; init; } = "gemini-helium";
    public string DecisionModel { get; init; } = "gemini-decision-2";
    public string VoiceModel { get; init; } = "gemini-live-1";
    public string? ProtectedKey
    {
        get; init;
    }

    public void Validate()
    {
        if (Provider is not ("gemini" or "antigravity" or "offline"))
            throw new ModelException("invalid_provider", "Choose offline, gemini or antigravity.");
        if (ChatModel is null || !Regex.IsMatch(ChatModel, @"\Agemini-[a-z0-9][a-z0-9._-]{0,78}\z") ||
            ChatModel.StartsWith("gemini-live-", StringComparison.Ordinal) ||
            ChatModel.StartsWith("gemini-decision-", StringComparison.Ordinal))
            throw new ModelException("invalid_model", "Choose a Gemini chat model, such as gemini-helium.");
        if (DecisionModel is not ("gemini-decision-2" or "gemini-decision-1"))
            throw new ModelException("invalid_model", "Choose gemini-decision-2 or gemini-decision-1.");
        if (VoiceModel is not ("gemini-live-1" or "gemini-live-duplex-1"))
            throw new ModelException("invalid_model", "Choose gemini-live-1 or gemini-live-duplex-1.");
    }
}

internal sealed class ModelSettingsStore(string root, Func<string, string?> environment)
{
    private readonly string path = Path.Combine(Path.GetFullPath(root), "model-provider.json");

    public ModelSettings Read()
    {
        try
        {
            var file = new FileInfo(path);
            if (!file.Exists)
                return new ModelSettings();
            if (file.Length > 32768 || file.Attributes.HasFlag(FileAttributes.ReparsePoint))
                throw new InvalidDataException();
            using var stream = file.OpenRead();
            var settings = JsonSerializer.Deserialize<ModelSettings>(stream, JsonSerializerOptions.Web)
                ?? throw new JsonException();
            settings.Validate();
            return settings;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidDataException)
        {
            throw new ModelException("settings_error", "Cannot read the connection settings. Check access or reset the connection.");
        }
    }

    public void Save(ModelSettings settings)
    {
        settings.Validate();
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write, Share = FileShare.None };
            if (!OperatingSystem.IsWindows())
                options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
            using (var stream = new FileStream(temp, options))
            {
                JsonSerializer.Serialize(stream, settings, JsonSerializerOptions.Web);
                stream.Flush(flushToDisk: true);
            }
            File.Move(temp, path, overwrite: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            throw new ModelException("settings_error", "Could not save the connection settings for this account.");
        }
        finally
        {
            try
            {
                File.Delete(temp);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
    }

    public void Forget()
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            throw new ModelException("settings_error", "Could not remove the saved connection settings.");
        }
    }

    public string KeySource(ModelSettings settings)
    {
        if (settings.ProtectedKey is { Length: > 0 })
            return "windows";
        if (!string.IsNullOrWhiteSpace(environment("GEMINI_API_KEY")))
            return "GEMINI_API_KEY";
        if (!string.IsNullOrWhiteSpace(environment("GOOGLE_API_KEY")))
            return "GOOGLE_API_KEY";
        return "none";
    }

    internal static string Protect(string apiKey)
    {
        if (!OperatingSystem.IsWindows())
            throw new ModelException("key_storage", "Set GEMINI_API_KEY in the process environment on this platform.");
        var bytes = Encoding.UTF8.GetBytes(CheckKey(apiKey));
        try
        {
            return Convert.ToBase64String(ProtectedData.Protect(bytes, null, DataProtectionScope.CurrentUser));
        }
        catch (CryptographicException)
        {
            throw new ModelException("key_storage", "Windows could not protect the key for the current account.");
        }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }

    public string GetKey(ModelSettings settings)
    {
        var source = KeySource(settings);
        if (source == "none")
            throw new ModelException("key_required", "Save a Gemini API key or set GEMINI_API_KEY first.");
        if (source != "windows")
            return CheckKey(environment(source));
        if (!OperatingSystem.IsWindows())
            throw new ModelException("key_storage", "Reset the saved connection and set GEMINI_API_KEY on this platform.");
        try
        {
            var bytes = ProtectedData.Unprotect(Convert.FromBase64String(settings.ProtectedKey!), null, DataProtectionScope.CurrentUser);
            try
            {
                return CheckKey(Encoding.UTF8.GetString(bytes));
            }
            finally { CryptographicOperations.ZeroMemory(bytes); }
        }
        catch (Exception e) when (e is FormatException or CryptographicException)
        {
            throw new ModelException("key_storage", "This Windows account cannot read the saved key. Save the key again.");
        }
    }

    private static string CheckKey(string? value)
    {
        var key = value?.Trim();
        if (key is not { Length: >= 8 and <= 1024 } || key.Any(c => c < '!' || c > '~'))
            throw new ModelException("invalid_key", "The API key is empty or has invalid characters.");
        return key;
    }
}
