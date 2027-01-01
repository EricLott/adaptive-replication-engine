# Model connections

Keep **Offline** selected to run a study without contacting a model. The engine runs Python and compares the outputs locally. An assistant can suggest a next step or explain the evidence. It has no operation to change a tolerance, accept a repair or issue a verdict.

## One-time setup

1. Select **Gemini** for chat, scored decisions and voice. Enter your own [Gemini API key](https://aistudio.google.com/docs/api-key) in the connection prompt. Only send material you have permission to share. Requests can incur charges.
2. To use an existing **Antigravity** account instead, install the [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) and run `agy login` separately. Select Antigravity in the app. This mode provides chat and structured choices. Voice requires Gemini.
3. Check the selected provider before you start. **Configured** means the engine found local credentials or a CLI executable. Only a successful request confirms account access. No API test runs on startup.

Windows protects the saved key under the [current user account](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.dataprotectionscope?view=net-10.0) using DPAPI. Processes running as that user can also access it. The engine stores provider settings in `model-provider.json` under the host data directory. Keep that directory outside imported studies and shared folders. Keep keys out of command arguments, prompts and study files.

For unattended use, supply `GEMINI_API_KEY` to the CLI process through a secret manager and explicitly select Gemini. The engine checks the Windows key first, then `GEMINI_API_KEY`, then `GOOGLE_API_KEY`. On other operating systems, use a process environment variable. **Offline** keeps saved settings for later. **Forget** removes the local settings and key. It leaves environment variables and the signed-in Antigravity account alone. Revoke compromised keys at Google.

## What each request sends

Online chat can reference up to three previous exchanges in the same open panel. The app sends at most 2,048 characters per earlier question and answer. Closing the panel or switching modes clears that conversation in Adaptive. The CLI accepts an optional `--conversation history.json` file with an array of `{"question":"…","answer":"…"}` pairs. Decisions and voice use the selected run summary without the chat. The provider's own retention rules still apply.

| Action | Input and output |
| --- | --- |
| Chat | A question and the supplied study summary. Gemini returns the last text answer. An Antigravity call returns its final response. |
| Decision | A description of the issue and a fixed set of action IDs and descriptions. Gemini returns a choice, confidence and the probability of each option. Antigravity returns a constrained choice without confidence scores. |
| Voice | The supplied study summary and live microphone audio. The desktop receives captions and audio. Start only with the consent of nearby speakers. The CLI does not save audio. |

The CLI builds a summary from the selected run. It includes metric keys, units, comparison rules, numbers and execution status. Check the preview for sensitive names before sending. It omits file paths, paper excerpts, file contents and Python logs. The provider does not open a study or upload a folder. A choice model always picks from the available options. Include a review option for ambiguous evidence. Check a proposed action locally before use. Missing usage counts mean the provider did not report them.

## Adapter contracts

The contracts below follow the Google documentation reviewed January 1, 2027. The Gemini clients use the fixed host `generativelanguage.googleapis.com`, TLS and the `x-goog-api-key` header. They refuse redirects and do not retry paid requests or switch models automatically.

- [Chat](https://aistudio.google.com/docs/text-generation) uses `POST /v1beta/interactions` and `Api-Revision: 2026-05-20`. The default model is `gemini-helium`. Each nonstreaming request sets `store` to false. The CLI accepts only a completed [model output](https://aistudio.google.com/docs/migrate-to-interactions) and discards other steps.
- [Decisions](https://aistudio.google.com/docs/decisions-api) use `POST /v1beta/decisions` with a `choice` question. The default is `gemini-decision-2`. The optional `gemini-decision-1` has different calibration. Recheck any thresholds when changing models.
- [Live Interactions](https://aistudio.google.com/docs/live-api/live-interactions#wire-events) use `wss://generativelanguage.googleapis.com/v1beta/interactions/live`. The default `gemini-live-1` supports interruption. The optional `gemini-live-duplex-1` supports overlapping speech and listening. Both use `store: false`. This setting does not guarantee zero provider retention.
- [Antigravity headless mode](https://antigravity.google/docs/cli/headless/) receives one JSON prompt on standard input in an empty temporary directory. Only generated option IDs appear in the command schema. The CLI uses the account's default model, plan mode, [strict permissions](https://antigravity.google/docs/permissions/?tab=cli) and explicit deny rules for file access, commands, web tools and MCP. It disables slash commands and uses a dedicated process. Use a trusted installation and account. Local hooks, conversation history and provider retention are under Antigravity's control.

## Voice stream for desktop clients

Exchange one JSON object per line using the voice command's standard streams.

1. Wait for `{"type":"ready","model":"gemini-live-1","sampleRate":24000}`. Start microphone capture with echo cancellation.
2. Send `{"type":"audio","data":"…"}` with base64-encoded, signed 16-bit little-endian mono PCM at 16 kHz. Send 3,200 bytes every 100 ms. Omit file headers. Read and play incoming `audio` events at 24 kHz.
3. Replace the visible caption with each `transcript` event's full `text` for its `id`. The `source` is `user` or `model`. The `final` flag closes the caption. Flush the playback queue on `interrupted`. An `idle` event means the model has finished a turn.
4. For mute, suspend microphone capture and send `{"type":"mute"}`. Resume by sending audio. [Duplex sessions](https://aistudio.google.com/docs/live-api/duplex#websocket-keepalive) need continuous input. The CLI sends silence during pauses. Muted time is billable. Keep playback buffering near 250 ms for Duplex.
5. Stop capture and send `{"type":"stop"}` to finish or `{"type":"cancel"}` to abort. Wait for `ended` or an error before closing the process. The CLI limits a voice session to ten minutes. Start a new session after an interruption to the connection.

## Verification

`tests/Models/ModelTests.cs` uses a synthetic key, fake HTTP responses, a simulated agent process and a fragmented WebSocket stream. It exercises credential storage, authorization errors, invalid decisions, audio, captions, mute and cancellation. These tests do not verify provider account access or device audio. A live test sends data to the selected provider and may cost money.
