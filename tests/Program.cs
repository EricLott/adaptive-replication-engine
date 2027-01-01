using Are.Tests;

if (args.Length > 0 && args[0] is "serve" or "voice")
{
    await DesktopFixture.Run(args);
    return;
}
NumericalTests.Run();
await ModelTests.RunAsync();
Console.WriteLine("Model adapter checks passed.");
