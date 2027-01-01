using System.Text.Json;

namespace Are.Tests;

internal static class NumericalTests
{
    public static void Run()
    {
        int n = 0;
        void Check(bool pass, string id)
        {
            if (!pass)
                throw new Exception("Evidence regression: " + id);
            n++;
        }
        void Reject(string text)
        {
            bool failed = false;
            try
            {
                Data.Decode<Request>(text).NewClaims();
            }
            catch (Exception e) when (e is UserError or JsonException) { failed = true; }
            Check(failed, text);
        }
        string[] invalid = ["1e-29","-0.00000000000000000000000000001","1.00000000000000000000000000001",
            "79228162514264337593543950336","-1e60","NaN","Infinity","","5x"];
        foreach (var text in invalid)
            Check(!Data.TryNumber(text, out _), text);
        foreach (var text in new[] { "0", "-0.0", "0.0e-200", "-23.450000", "1e-28", ".5", "1.024e+15", "-79228162514264337593543950335" })
            Check(Data.TryNumber(text, out _), text);
        Reject("""{"claims":[{"key":"x","locator":"Table 1"}]}""");
        Reject("""{"claims":[{"key":"x","expected":0,"expected":10,"locator":"p1"}]}""");
        Reject("""{"claims":[{"key":"x","expected":1e-29,"locator":"page"}]}""");
        Reject("""{"claims":[{"key":"x","expected":4.123,"digits":2,"locator":"P"}]}""");
        Reject("""{"claims":[{"key":"x","expected":1,"digits":1,"tolerance":0,"locator":"P"}]}""");
        Reject("""{"claims":[{"key":"x","expected":null,"locator":"P"}]}""");
        Reject("""{"claims":[{"key":"x","expected":9.1,"locator":""}]}""");
        Reject("""{"claims":[{"key":"x","expected":0,"locator":"p1"},{"key":"x","expected":0,"locator":"p2"}]}""");
        foreach (var text in new[]{"x = 1\nx = 1","x = 1\nx = NaN","x = 1e-45","{\"x\":false,\"x\":1}",
                                  "{\"x\":1,\"x\":[1]}","x = 0\n{\"x\":null}","x = 1\nx = 1e999"})
        {
            var p = Verification.Parse(text);
            Check(!p.Values.ContainsKey("x") && p.Ambiguous.Contains("x"), text);
        }
        var values = Verification.Parse("value = 0.0015\npct: 88%\n{\"g\":1.52e-2}\nraw = -4");
        Check(values.Values.Count == 4, "printed numbers");
        var checks = Verification.Check([new("value",0.002m,"P",Digits:3),new("pct",88,"P"),new("g",0.015m,"P",Tolerance:.0002m),
            new("raw",-4,"P"),new("missing",0,"P")], values.Values, values.Ambiguous);
        Check(checks.Take(4).All(t => t.Matched == true) && checks.Last().Matched == null, "comparison and absence");
        var paper = string.Join(" ", Enumerable.Repeat("2018 ", 500)) + "\fAppendix\fOverall 44/50 88%";
        var global = Repository.Discover(paper);
        Check(global.Length == 150 && global.Any(c => c.Location == "Page 3, line 1" && c.Number == "88"), "late number");
        Check(Repository.Discover(paper, "Overall").Select(c => c.Number).Order().SequenceEqual(new[] { "44", "50", "88" }), "paper search");
        Check(Repository.Discover(paper, "absent").Length == 0, "empty search");
        var exact = Data.Decode<Request>("""{"claims":[{"key":"x","expected":0,"locator":"page 1"}]}""").NewClaims();
        Check(exact is [{ Expected: 0 }], "explicit zero");
        var longClaim = Data.Decode<Request>("""{"claims":[{"key":"x","expected":"9007199254740993.02","tolerance":"0.0000000000000000000000000001","locator":"p"}]}""").NewClaims()!.Single();
        Check(longClaim.ExpectedText == "9007199254740993.02" && longClaim.ToleranceText == "0.0000000000000000000000000001", "desktop exact decimal text");
        Check(Data.Decode<Claim>(JsonSerializer.Serialize(longClaim, Data.Json)) == longClaim, "decimal JSON round trip");
        Check(new Claim("x", 0.3m, "p", Digits: 2).ExpectedText == "0.30", "fixed display precision");
        Reject("""{"claims":[{"key":"x","expected":"1e-29","locator":"p"}]}""");
        Reject("""{"claims":[{"key":"x","expected":"NaN","locator":"p"}]}""");
        var edge = Verification.Check([new("x", -0.1m, "p", Tolerance: 10000000000000000000000000000m)],
            new()
            {
                ["x"] = 10000000000000000000000000000m
            }, []).Single();
        Check(edge.Matched is null && edge.Difference is null, "never accept a rounded difference at the tolerance boundary");
        Check(Data.Difference(0.0000000000000000000000000003m, 0.0000000000000000000000000002m) == 1e-28m, "smallest exact delta");
        Check(Data.Difference(-4.200m, 4.20m) == -8.4m, "signed exact delta");
        Console.WriteLine($"Passed {n} number, comparison and paper checks.");
    }
}
