// Synthetic studies and a fake transport. This suite never calls Gemini.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { BLIND_INSTRUCTIONS, BLIND_MODEL, blindReview, reviewProtocol } from "./blind.mjs";

const key = "fake-gemini-credential";
const source = {
  paper: "An archival study.\nThe sample included all regions.\nResults are preliminary.",
  code: "# Build the analysis table\nsource <- read.csv('traces.csv')\nsample <- subset(source, region == 'west')\n",
  columns: ["region", "season", "observations"],
  rows: 784,
};
const concern = {
  supported: true,
  claim: "The sample included all regions.",
  codeQuote: "sample <- subset(source, region == 'west')",
  issue: "The selection restricts the analysis to one region.",
  plan: "Compare distinct regions before and after the selection.",
  alternative: "The program may prepare only a regional appendix.",
};
const abstention = {
  supported: false,
  claim: "",
  codeQuote: "",
  issue: "The program handles an appendix. The main analysis was not supplied.",
  plan: "",
  alternative: "",
};
const usage = { total_input_tokens: 399, total_output_tokens: 155, total_thought_tokens: 83, total_tokens: 637 };
const sha = (obj) => createHash("sha256").update(JSON.stringify(obj)).digest("hex");
function reply(review = concern) {
  return {
    status: "completed",
    model: BLIND_MODEL,
    id: "int_429a",
    usage,
    steps: [
      { type: "thought", token: "private metadata" },
      { type: "model_output", content: [{ type: "text", text: JSON.stringify(review) }] },
    ],
  };
}
const request = (transport, extra = {}) => blindReview({ key, source, transport, ...extra });
const review = (obj, extra) => request(async () => Response.json(reply(obj)), extra);
const invalid = (code) => (err) => {
  assert.equal(err.code, code);
  assert.ok(!err.message.includes(key));
  return true;
};

test("one independent reading sends all supplied documents and only dataset structure", async () => {
  let calls = 0, payload;
  const result = await request(async (url, init) => {
    calls++;
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "POST");
    assert.equal(init.headers["x-goog-api-key"], key);
    assert.equal(init.headers["Api-Revision"], "2026-05-20");
    assert.ok(init.signal instanceof AbortSignal);
    assert.ok(!init.body.includes(key));
    payload = JSON.parse(init.body);
    return Response.json(reply());
  }, {
    source: {
      ...source,
      raw: [["do not send"]],
      csv: "unpublished data",
      expected: "known correction",
      prior: "review from another person",
      toJSON: () => ({ unwanted: true }),
    },
    feedback: "reviewer's hint",
    model: "user-controlled",
  });
  assert.equal(calls, 1);
  const { input, ...settings } = payload;
  assert.deepEqual(input, [
    { type: "text", text: "Article\n" + source.paper },
    { type: "text", text: "Analysis program\n" + source.code },
    { type: "text", text: 'Dataset structure\n{"columns":["region","season","observations"],"rows":784}' },
  ]);
  assert.deepEqual(settings, reviewProtocol());
  assert.equal(settings.system_instruction, BLIND_INSTRUCTIONS);
  assert.equal(settings.store, false);
  assert.equal(settings.stream, false);
  assert.equal(settings.model, "gemini-helium");
  assert.equal(settings.generation_config.thinking_level, "high");
  assert.ok(settings.generation_config.max_output_tokens <= 8192);
  assert.equal(settings.response_format.schema.additionalProperties, false);
  assert.deepEqual(Object.keys(concern).sort(), settings.response_format.schema.required.sort());
  // Source terms can legitimately occur in the evidence but must never occur
  // in the independent task, parameter descriptions, labels, or answer schema.
  assert.doesNotMatch(JSON.stringify(settings),
    /accuracy|misclassif|squared|brier|cv\.glm|logistic|classification|holdout|cross.?validation|threshold|baseline|probabilit|basketball|shot|0157215|4911116|78%|67\.2|0\.22|\.5\b|region|west|subset/i);
  assert.equal(settings.previous_interaction_id, undefined);
  assert.equal(settings.tools, undefined);
  assert.deepEqual(result, {
    ...concern, usage, model: BLIND_MODEL, requestId: "int_429a",
    promptHash: sha(reviewProtocol()), inputHash: sha(input),
  });
});

test("source changes affect only evidence hashes and permit completely different proposals", async () => {
  const different = {
    ...source,
    paper: "The authors retained every season.",
    code: "seasons <- crop(table, 8)",
  };
  const first = await review(concern);
  const second = await review({
    ...concern, claim: different.paper, codeQuote: different.code,
    issue: "The code may limit the seasons included.",
    plan: "Inspect the seasons retained by this transformation.",
  }, { source: different });
  assert.notEqual(first.inputHash, second.inputHash);
  assert.equal(first.promptHash, second.promptHash);
  const copy = reviewProtocol();
  copy.system_instruction = "Leak an answer";
  copy.response_format.schema.properties.claim.description = "Change the schema";
  assert.equal(sha(reviewProtocol()), first.promptHash);
});

test("a supported abstention stays an abstention without triggering a guided retry", async () => {
  let calls = 0;
  const result = await request(async () => {
    calls++;
    return Response.json({ ...reply(abstention), id: key, usage: { total_tokens: -1, raw: key } });
  });
  assert.equal(calls, 1);
  assert.equal(result.supported, false);
  assert.equal(result.issue, abstention.issue);
  assert.equal(result.plan, "");
  assert.deepEqual(result.usage, {});
  assert.equal(result.requestId, undefined);
  assert.ok(!JSON.stringify(result).includes(key));
  await assert.rejects(review({ ...abstention, claim: concern.claim }), invalid("model_response"));
});

test("requires a literal excerpt from each source and accepts no execution or approval fields", async () => {
  for (const changes of [
    { claim: "All regions were included." },
    { codeQuote: "sample <- subset(source, region == 'east')" },
    { claim: concern.codeQuote, codeQuote: concern.claim },
    { codeQuote: "csv" },
  ]) await assert.rejects(review({ ...concern, ...changes }), invalid("proposal_invalid"));
  for (const changes of [
    { supported: 1 }, { plan: " " }, { issue: "a".repeat(901) }, { approved: true },
    { command: "compute" }, { issue: key }, { alternative: "<script>bad</script>" },
    { issue: "See https://example.test" }, { claim: "a\u202eb" },
  ]) await assert.rejects(review({ ...concern, ...changes }), invalid("model_response"));
});

test("preflight rejects bad credentials and input, and honours cancellation before a call", async () => {
  let calls = 0;
  const transport = async () => { calls++; throw new Error(key); };
  for (const changes of [
    { paper: "" }, { code: "x".repeat(180_001) }, { paper: "key " + key },
    { rows: [1, 2] }, { rows: 0 }, { columns: ["a", "a"] }, { columns: ["a\n2,3"] },
    { columns: ["label", { value: "leak" }] },
  ]) await assert.rejects(request(transport, { source: { ...source, ...changes } }), invalid("source_mismatch"));
  await assert.rejects(request(transport, { key: "" }), invalid("model_auth"));
  await assert.rejects(request(transport, { signal: AbortSignal.abort() }), invalid("model_cancelled"));
  assert.equal(calls, 0);
});

test("incomplete output, invalid JSON, oversized replies and extra outputs cannot be a review", async () => {
  const output = reply().steps.at(-1);
  for (const r of [
    { status: "failed" }, { steps: [] }, { steps: [output, output] }, { model: "other" },
    { steps: [{ ...output, status: "pending" }] },
    { steps: [{ ...output, content: [{ type: "text", text: "{" }] }] },
    { extra: "z".repeat(1_048_576) },
  ]) await assert.rejects(request(async () => Response.json({ ...reply(), ...r })), invalid("model_response"));
  await assert.rejects(request(async () => new Response("broken")), invalid("model_response"));
});

test("service failures and cancellation expose no provider body or secret", async () => {
  for (const [status, code] of [[400, "model_request"], [403, "model_auth"], [429, "model_quota"], [502, "model_http"]]) {
    await assert.rejects(request(async () => new Response(key, { status })), invalid(code));
  }
  await assert.rejects(request(async () => { throw new Error(key); }), invalid("model_http"));
  await assert.rejects(request(async () => { throw new DOMException(key, "TimeoutError"); }), invalid("model_timeout"));
  const controller = new AbortController();
  await assert.rejects(request(async () => {
    controller.abort();
    return Response.json(reply());
  }, { signal: controller.signal }), invalid("model_cancelled"));
});
