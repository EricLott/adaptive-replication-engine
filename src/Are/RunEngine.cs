using System.Text;
using System.Text.Json;

namespace Are;

internal sealed class RunEngine(Library library, Worker worker)
{
    public async Task<Attempt> Run(Study study, Request request, CancellationToken ct)
    {
        var parent = request.Command == "run" ? null : library.Get(study, request.Run);
        var entry = parent?.Entry ?? study.Entry;
        var claims = parent?.Claims ?? study.Claims;
        var seconds = request.Timeout ?? parent?.Timeout ?? 15;
        if (seconds is < 1 or > 120)
            throw new UserError("Set the execution limit between 1 and 120 seconds.");
        string kind = request.Command;
        if (kind == "run")
            kind = "original";
        string? parentId = parent?.Id;
        Fix? fix = parent?.Applied;
        string? ruleId = parent?.RuleId;
        Variation? variation = null;
        string? replay = null;
        if (kind == "repair")
        {
            if (parent?.Status != "blocked" || parent.Suggestion == null || parent.Applied != null || parent.Variation != null)
                throw new UserError("Select a blocked original run that has an unambiguous repair.");
            fix = parent.Suggestion;
            if (request.Reuse)
            {
                ruleId = library.Applicable(fix)?.Id;
                if (ruleId == null)
                    throw new UserError("No active reviewed rule fits this repair.");
            }
        }
        else if (kind == "sensitivity")
        {
            if (parent == null || parent.Status is not ("matched" or "different") || parent.Variation != null)
                throw new UserError("Choose a completed baseline with comparable values.");
            variation = request.Test ?? (request.Mode != null ? new Variation(Data.Require(request.File, "data file"), request.Mode, request.Column, request.Row, request.Value) : study.Test)
                ?? throw new UserError("Choose a CSV or TSV and the one change to test.");
        }
        else if (kind == "replay")
        {
            replay = parent!.Id;
            parentId = parent.Parent;
            variation = parent.Variation;
        }
        Repository.RequireEntry(study.Files, entry);
        var workdir = Path.Combine(library.Root, "work", Data.Id());
        Directory.CreateDirectory(workdir);
        Attempt attempt;
        try
        {
            library.Stage(study, workdir);
            string? change = null, changedHash = null;
            if (variation != null)
                (change, changedHash) = Sensitivity.Apply(workdir, study.Files, variation);
            var fingerprint = Attempt.Fingerprint(study.Snapshot, entry, claims, fix, variation, changedHash);
            if (replay != null && parent!.InputHash != fingerprint)
                throw new UserError("The saved inputs no longer match the selected run.", "integrity");
            var baseline = variation == null ? null : library.Get(study, parentId!);
            if (replay != null && baseline != null)
                Verification.CheckSaved(parent!, baseline);
            if (fix != null)
            {
                var previous = library.Get(study, parentId!);
                if (previous.Variation != null)
                    throw new UserError("Invalid baseline for repair.");
                if (previous.Applied != null)
                    previous = library.Get(study, previous.Parent);
                var allowed = Prepare.Diagnose(workdir, entry, study.Files, previous.Execution.Stderr);
                if (allowed != fix || previous.Suggestion != fix)
                    throw new UserError("The recorded repair does not apply to the original package.", "integrity");
            }
            var execution = new Execution(1, "", "", "The script could not be prepared.", false, 0);
            Fix? suggestion = null;
            try
            {
                string path = Prepare.Stage(workdir, entry, fix);
                execution = await worker.Execute(new(workdir, path, seconds), ct);
                if (execution.ExitCode != 0 && !execution.Limited && fix == null && variation == null)
                    suggestion = Prepare.Diagnose(workdir, entry, study.Files, execution.Stderr);
            }
            catch (Exception ex) when (ex is JsonException or InvalidDataException or UserError or KeyNotFoundException or DecoderFallbackException)
            {
                execution = execution with
                {
                    Error = ex.Message
                };
            }
            var (values, results) = Verification.Measure(execution, claims, baseline);
            var (status, summary) = Verification.Describe(execution, results, fix, suggestion, variation != null);
            attempt = new(Data.Id(), study.Id, DateTimeOffset.UtcNow, study.Snapshot, entry, claims, kind, status, summary, execution, results,
                values, suggestion, fix, parentId, replay, ruleId, variation, change, fingerprint, Data.Version, seconds,
                PlanRevision: parent?.PlanRevision ?? study.PlanRevision, ChangedFileSha256: changedHash,
                BaselineSha256: baseline?.BaselineFingerprint());
            library.Record(study, attempt);
        }
        finally
        {
            // workdir is created here from a fresh random ID. No user path enters the deletion target.
            if (Directory.Exists(workdir))
                Directory.Delete(workdir, true);
        }
        if (request.Reuse && kind == "original" && library.Applicable(attempt.Suggestion) != null)
            return await Run(study, new()
            {
                Command = "repair",
                Run = attempt.Id,
                Reuse = true,
                Timeout = seconds
            }, ct);
        return attempt;
    }
}
