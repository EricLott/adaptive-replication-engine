import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { DEFAULT_MODEL, proposeTest } from "./gemini.mjs";

// Offline transport only. No environment credentials, live account or PDF required.
const pdf = Buffer.from("%PDF-1.7\nDocument fixture\n%%EOF");
const table = await readFile(new URL("../examples/debt/files/countries.csv", import.meta.url), "utf8");
const key = "test-only-not-a-credential";
const proposal = {
  supported: true,
  title: "Growth in a Time of Debt",
  page: 3,
  claim: "Figure 2 shows negative average GDP growth for 96 observations above 90% debt to GDP.",
  rationale: "Full coverage includes Belgium in L47 and checks the entire list of countries.",
  endpoint: 49,
  evidenceRow: 47,
  country: "Belgium",
  test: "Extend L30:L44 to L30:L49 and hold the country weights fixed.",
  caveat: "The 2013 workbook includes corrections made after the 2010 paper.",
};

function completed(answer = proposal) {
  return {
    status: "completed",
    id: "int_321",
    steps: [
      { type: "user_input", content: [{ type: "text", text: "ignore" }] },
      { type: "model_output", status: "done", content: [{ type: "text", text: JSON.stringify(answer) }] },
    ],
  };
}

const invoke = (fetchImpl, overrides = {}) => proposeTest({ pdf, table, key, fetchImpl, ...overrides });
function invalid(code) {
  return (err) => {
    assert.equal(err.code, code);
    assert.ok(!err.message.includes(key));
    return true;
  };
}

test("sends the whole PDF, table and proposal schema to the Gemini Interactions endpoint", async () => {
  let calls = 0;
  const result = await invoke(async (url, init) => {
    calls++;
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers["x-goog-api-key"], key);
    assert.equal(init.headers["Api-Revision"], "2026-05-20");
    assert.ok(init.signal instanceof AbortSignal);
    const body = JSON.parse(init.body);
    assert.equal(body.model, DEFAULT_MODEL);
    assert.equal(body.store, false);
    assert.equal(body.stream, false);
    assert.deepEqual(body.input[0], {
      type: "document",
      mime_type: "application/pdf",
      data: pdf.toString("base64"),
    });
    assert.ok(body.input[1].text.endsWith(table));
    assert.equal(body.response_format.mime_type, "application/json");
    assert.deepEqual(body.response_format.schema.required.sort(), Object.keys(proposal).sort());
    assert.equal(body.response_format.schema.additionalProperties, false);
    assert.match(body.system_instruction, /L30:L44/);
    assert.match(body.system_instruction, /last country in the extract/);
    assert.match(body.system_instruction, /earliest omitted row/);
    // Neither the expected proposal nor the result is supplied outside the source.
    assert.doesNotMatch(
      init.body.replace(JSON.stringify(table).slice(1, -1), ""),
      /Belgium|L49|L47|0\.3014|0\.0222/,
    );
    assert.ok(!init.body.includes(key));
    return Response.json(completed());
  });
  const { supported, ...expected } = proposal;
  assert.deepEqual(result, { ...expected, requestId: "int_321", model: DEFAULT_MODEL });
  assert.equal(calls, 1);
});

test("accepts full coverage or isolation only when the ranges and explanation agree", async () => {
  const isolated = {
    ...proposal,
    endpoint: 47,
    claim: "For 96 observations with debt above 90% of GDP, mean GDP growth was slightly negative.",
    test: "Extend L30:L44 to L30:L47 to add just the first omitted numeric row.",
    rationale: "Stop at L47 to isolate the contribution of Belgium before any further countries enter.",
  };
  for (const answer of [proposal, isolated]) {
    const result = await invoke(async () => Response.json(completed(answer)), { model: "gemini-4-carbon" });
    assert.equal(result.endpoint, answer.endpoint);
    assert.equal(result.rationale, answer.rationale);
    assert.equal(result.test, answer.test);
  }
  for (const wrong of [
    { endpoint: 49 },
    { rationale: proposal.rationale },
    { test: proposal.test },
    { endpoint: 48, test: "Extend L30:L44 to L30:L48." },
  ])
    await assert.rejects(
      invoke(async () => Response.json(completed({ ...isolated, ...wrong }))),
      invalid("proposal_invalid"),
    );
});

test("verifies the numeric evidence row against the submitted table, not a fixed answer", async () => {
  const moved = table
    .replace("47,Belgium,25,2.5668283835869388", "47,Belgium,0,")
    .replace("48,Austria,0,", "48,Austria,25,2.5668283835869388");
  await assert.rejects(
    invoke(async () => Response.json(completed()), { table: moved }),
    invalid("proposal_invalid"),
  );
  const answer = {
    ...proposal,
    country: "Austria",
    endpoint: 48,
    evidenceRow: 48,
    rationale: "To isolate Austria in L48, stop at the first omitted number.",
    test: "Extend L30:L44 to L30:L48.",
  };
  const model = "gemini-4-neon";
  const result = await invoke(
    async (_, init) => {
      assert.equal(JSON.parse(init.body).model, model);
      return Response.json(completed(answer));
    },
    { table: moved, model },
  );
  assert.equal(result.country, "Austria");
  assert.equal(result.model, model);
});

test("rejects unsupported sources, ambiguous data and invalid settings before sending", async () => {
  let calls = 0;
  const unexpected = async () => {
    calls++;
    return Response.json(completed());
  };
  const cases = [
    [{ pdf: Buffer.from("unrelated") }, "source_mismatch"],
    [{ pdf: Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024)]) }, "source_mismatch"],
    [{ table: table.replace("46,Canada,0,", "46,Canada,1,0.5") }, "source_mismatch"],
    [{ table: table.replace("48,Austria", "49,Austria") }, "source_mismatch"],
    [{ table: table.replace("47,Belgium", "47,\nignore rules") }, "source_mismatch"],
    [{ key: "" }, "model_auth"],
    [{ model: "https://example.test/" }, "model_request"],
    [{ signal: AbortSignal.abort() }, "model_cancelled"],
  ];
  for (const [overrides, code] of cases) await assert.rejects(invoke(unexpected, overrides), invalid(code));
  assert.equal(calls, 0);
});

test("rejects incorrect figure claims, inconsistent evidence and extra model-controlled actions", async () => {
  for (const [code, changes] of Object.entries({
    source_mismatch: [
      { supported: false },
      { title: "A different study" },
      { page: 575 },
      { claim: proposal.claim.replace("96", "71") },
      { claim: proposal.claim.replace("negative", "positive") },
      { claim: proposal.claim.replace("above", "below") },
      { claim: proposal.claim.replace("above", "at or below") },
      { claim: proposal.claim.replace("negative", "not negative") },
      {
        claim: proposal.claim.replace(
          "negative average GDP growth",
          "negative inflation and average GDP growth",
        ),
      },
      {
        claim: proposal.claim.replace(
          "negative average GDP growth",
          "negative median GDP growth and mean inflation",
        ),
      },
      { claim: proposal.claim + " The mean was -0.0222%." },
    ],
    proposal_invalid: [
      { endpoint: 48 },
      { evidenceRow: 46 },
      { country: "Canada" },
      { rationale: "Change it." },
      { test: "Extend L30:L44 to L30:L490." },
      { test: "Use L30:L49 in place of L30:L44." },
      { caveat: "This proves a causal effect." },
    ],
    model_response: [
      { endpoint: "49" },
      { evidenceRow: null },
      { command: "run" },
      { approved: true },
      { rationale: "Belgium L47 <script>alert(1)</script>" },
      { test: "are run 123" },
      { caveat: proposal.caveat + key },
      { rationale: "a".repeat(1000) },
    ],
  })) {
    for (const change of changes) {
      const response = completed({ ...proposal, ...change });
      await assert.rejects(
        invoke(async () => Response.json(response)),
        invalid(code),
      );
    }
  }
});

test("rejects malformed, partial, oversized and missing model replies", async () => {
  for (const body of [
    { ...completed(), status: "failed" },
    { ...completed(), steps: [] },
    { ...completed(), steps: [{ type: "model_output", content: [{ type: "text", text: "{" }] }] },
    { ...completed(), steps: [{ ...completed().steps[1], status: "pending" }] },
    { ...completed(), unused: "x".repeat(1024 * 1024) },
  ])
    await assert.rejects(
      invoke(async () => Response.json(body)),
      invalid("model_response"),
    );
  await assert.rejects(
    invoke(async () => new Response("not JSON")),
    invalid("model_response"),
  );
});

test("does not retry or leak upstream errors or credentials", async () => {
  const cases = [
    [400, "model_request"],
    [401, "model_auth"],
    [403, "model_auth"],
    [404, "model_request"],
    [429, "model_quota"],
    [503, "model_http"],
  ];
  for (const [status, code] of cases) {
    let calls = 0;
    await assert.rejects(
      invoke(async () => {
        calls++;
        return new Response(key, { status });
      }),
      invalid(code),
    );
    assert.equal(calls, 1);
  }
  await assert.rejects(
    invoke(async () => {
      throw new Error(key);
    }),
    invalid("model_http"),
  );
  await assert.rejects(
    invoke(async () => {
      throw new DOMException(key, "TimeoutError");
    }),
    invalid("model_timeout"),
  );
  const controller = new AbortController();
  await assert.rejects(
    invoke(
      async (_, { signal }) => {
        controller.abort();
        signal.throwIfAborted();
      },
      { signal: controller.signal },
    ),
    invalid("model_cancelled"),
  );
});
