# Third-party notices

The files in `LICENSES` accompany Adaptive Replication Engine. Individual components retain their original licenses. Component availability depends on the target operating system.

| Component | Use | Source and notice |
| --- | --- | --- |
| Microsoft .NET runtime 10.0.10 and ProtectedData 10.0.0 | CLI, desktop and Windows user credential storage | [dotnet/runtime](https://github.com/dotnet/runtime). See NET.txt, NET-Notices.txt and ProtectedData-Notices.txt |
| Windows Forms | Native Windows host | [dotnet/winforms](https://github.com/dotnet/winforms/tree/v10.0.10). See WindowsDesktop.txt and WindowsDesktop-Notices.txt |
| WebView2 SDK 1.0.4370.26 | Local Windows view and message bridge | [NuGet package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26). See WebView2.txt and WebView2-Notices.txt. The Evergreen Runtime is a separate system component |
| CPython 3.15.3 WASI | Embedded Python environment | [CPython WASI build](https://github.com/brettcannon/cpython-wasi-build/releases/tag/v3.15.3). See Python.txt and python/LICENSE |
| Wasmtime and its .NET binding 51.0.2 | WebAssembly execution | [Runtime](https://github.com/bytecodealliance/wasmtime/tree/v51.0.2) and [binding](https://github.com/bytecodealliance/wasmtime-dotnet/tree/bc815477c9609eeb2283a8cd9e2e8a7bf246ae91). See Wasmtime.txt and Wasmtime-dotnet.txt |
| PdfPig 0.1.15 | PDF text extraction | [Source](https://github.com/UglyToad/PdfPig/tree/f131f642976936e06ee91cb19d3ed728f9dd18b6). See PdfPig.txt |
| React, Fluent UI, Fluent System Icons, assistant-ui and dependencies | Native desktop interface and conversation controls | See Desktop-JavaScript.txt and ui/app.js.LEGAL.txt. Versions and license texts come from the actual browser bundle. The icons license is from [Microsoft](https://github.com/microsoft/fluentui-system-icons/blob/main/LICENSE) |
| Django-specific code smells | Offline published example | [STAR-RG source](https://github.com/STAR-RG/django-smells/tree/64b60a86ea8450295fcb1c161e9ce18c570c6993) and [data release](https://doi.org/10.5281/zenodo.21840281). See Django-study.txt and examples/django/files/LICENSE |

Leopoldo Teixeira and Eduardo Luiz Silva published the Django code and data. Adaptive includes the listed upstream files unchanged plus its own read-only calculation adapter, example metadata and written summary. The published paper remains at the authors' website.

The [debt and growth case](examples/debt/README.md) uses a small extract of facts from the published correction workbook by Carmen M. Reinhart and Kenneth S. Rogoff. See [Growth in a Time of Debt](https://rogoff.scholars.harvard.edu/publications/growth-time-debt) and [their corrections](https://carmenreinhart.com/wp-content/uploads/2020/02/36_data.pdf#page=8). Adaptive includes its own code and notes. The workbook and the papers remain with their publishers.

Antigravity CLI and Gemini are optional external services. No Antigravity executable, account credential, model weights or cloud subscription is included.
