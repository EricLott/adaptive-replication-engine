import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createLab } from "./server.mjs";
import { study, extractArticle, loadSource } from "./source.mjs";
import { reviewProtocol } from "./blind.mjs";
import { createHash } from "node:crypto";
import recording from "./recording.json" with { type: "json" };
import { readPaper, paperHash, paperUrl, tableHash } from "./paper.mjs";
const cli = process.env.ARE_CLI || fileURLToPath(new URL("../README.md", import.meta.url));
const fake = "isolated-server-example-only";
async function lab(t, opts = {}) {
  const server = await createLab({ cli, ...opts });
  await new Promise((res, rej) => server.once("error", rej).listen(0, "127.0.0.1", res));
  t.after(() => new Promise((done) => server.close(done)));
  const address = "http://127.0.0.1:" + server.address().port;
  const origin = opts.hosted ? address.replace("http://", "https://") : address;
  const get = (path) => fetch(address + path);
  const post = (path, obj, overrides = {}) =>
    fetch(address + path, {
      method: "POST",
      headers: { origin, "Content-Type": "application/json", "X-Adaptive": "review", ...overrides },
      body: JSON.stringify(obj),
    });
  return { get, post };
}
test("the blind route receives only pinned sources and cannot run a calculation", async (t) => {
  const {hash}=study;
  const source={paper:"Classification accuracy in this sample. The other claim is different.",
    code:"fit(data)",columns:["a","b"],rows:100};
  let reads=0, runs=0;
  const {get,post}=await lab(t,{
    key:fake, hosted:true, maxReads:2, sourceLoader:async()=>source,
    reviewer:async args=>{
      assert.deepEqual(Object.keys(args).sort(),["key","signal","source"]);
      assert.equal(args.key,fake);
      assert.deepEqual(args.source,source);
      return { supported:true,codeQuote:"fit(data)",claim:++reads===1 ? "The other claim is different." : "Classification accuracy in this sample." };
    },
    verify:async args=>{
      assert.deepEqual(Object.keys(args).sort(),["cli","signal"]);
      runs++;
      return {accepted:true};
    },
  });
  assert.deepEqual(await (await get("/api/audit/protocol")).json(),reviewProtocol());
  assert.deepEqual(await (await get("/api/audit")).json(),{hash,gemini:true,local:false});
  for(const extra of [{prompt:"hint"},{key:fake},{source:"input"},{hash:"other"},{proposal:{}}])
    assert.equal((await post("/api/audit/read",{hash,...extra})).status,400);
  for(const extra of [{approved:false},{hash:"other"},{score:1},{path:"file"},{key:fake},{proposal:{}}])
    assert.equal((await post("/api/audit/run",{hash,approved:true,...extra})).status,400);
  assert.equal((await post("/api/audit/run",{hash,approved:true},{origin:"https://other.example"})).status,403);
  assert.equal((await (await post("/api/audit/read",{hash})).json()).checkAvailable,false);
  assert.equal((await (await post("/api/audit/read",{hash})).json()).checkAvailable,true);
  assert.equal((await post("/api/audit/read",{hash})).status,429);
  assert.equal(reads,2);
  assert.equal(runs,0);
  assert.equal((await post("/api/audit/run",{hash,approved:true})).status,200);
  assert.equal(runs,1);
});

test("Antigravity is local, opt-in, rate limited and isolated from API credentials", async t => {
  const {hash} = study;
  const source = {paper:"Classification accuracy in this sample.", code:"fit(data)"};
  let calls = 0;
  const localReader = async args => {
    calls++;
    assert.deepEqual(Object.keys(args).sort(), ["signal", "source"]);
    assert.deepEqual(args.source, source);
    return {supported:true, claim:source.paper, codeQuote:source.code};
  };
  await assert.rejects(createLab({cli, hosted:true, localReader}), /local server/);
  const disabled = await lab(t, {hosted:true, key:fake});
  const request = {hash, provider:"antigravity"};
  assert.equal((await disabled.post("/api/audit/read", request)).status, 400);
  const {get,post} = await lab(t, {maxReads:1, key:fake, localReader, sourceLoader:async()=>source});
  assert.equal((await (await get("/api/audit")).json()).antigravity, true);
  for (const extra of [{key:fake}, {provider:"custom"}, {prompt:"hint"}, {command:"agy"}])
    assert.equal((await post("/api/audit/read", {...request,...extra})).status, 400);
  assert.equal((await post("/api/read", {...request,hash:paperHash})).status, 400);
  assert.equal((await post("/api/audit/read", request, {origin:"https://other.example"})).status, 403);
  assert.equal(calls, 0);
  const live = await (await post("/api/audit/read", request)).json();
  assert.equal(live.provider, "Antigravity CLI");
  assert.equal(live.checkAvailable, true);
  assert.ok(live.readAt && !live.recordedAt);
  assert.equal((await post("/api/audit/read", {hash})).status, 429);
  assert.equal(calls, 1);
});

test("a local CLI failure never substitutes a recording or leaks process errors", async t => {
  const {post} = await lab(t, {
    localReader:async()=>{ throw Error(fake); },
    sourceLoader:async()=>({paper:"paper",code:"code"}),
  });
  const res = await post("/api/audit/read", {hash:study.hash,provider:"antigravity"});
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.match(body.error, /Antigravity/);
  assert.ok(!body.error.includes(fake));
});

test("an abstention or unavailable source cannot become a recorded positive finding", async t=>{
  const {hash}=study;
  const service=await lab(t,{sourceLoader:async()=>({paper:"text",code:"R"}),
    reviewer:async()=>({supported:false,issue:"Uncertain"})});
  assert.equal((await service.post("/api/audit/read",{hash})).status,503);
  const body=await (await service.post("/api/audit/read",{hash,key:fake})).json();
  assert.equal(body.supported,false);
  assert.equal(body.checkAvailable,false);
  assert.equal(body.recordedAt,undefined);
  let called=false;
  const unavailable=await lab(t,{key:fake,sourceLoader:async()=>{throw Error("private");},
    reviewer:async()=>{called=true;}});
  const res=await unavailable.post("/api/audit/read",{hash});
  assert.equal(res.status,503);
  assert.ok(!(await res.text()).includes("private"));
  assert.equal(called,false);
});

test("article extraction retains results tables and rejects a changed archive",async()=>{
  const sample="<article-title>Article</article-title><abstract>Summary</abstract><body><p>First &amp; second</p><table><tr><td>one</td><td>two</td></tr></table></body>";
  assert.match(extractArticle(sample),/First & second\none \| two/);
  await assert.rejects(loadSource({fetchImpl:async()=>new Response(sample)}),/mismatch/);
  assert.equal(recording.sourceHash,study.hash);
  assert.equal(recording.codeHash,study.codeHash);
  assert.equal(recording.promptHash,createHash("sha256").update(JSON.stringify(reviewProtocol())).digest("hex"));
});

test("source edition and archived quote identities match without a new model request",{
  skip:!process.env.ARE_TEST_PUBLIC_SOURCE,
}, async()=>{
  const source=await loadSource();
  assert.ok(source.paper.includes(recording.claim));
  assert.ok(source.code.includes(recording.codeQuote));
  const input=[{type:"text",text:"Article\n"+source.paper},{type:"text",text:"Analysis program\n"+source.code},
    {type:"text",text:"Dataset structure\n"+JSON.stringify({columns:source.columns,rows:source.rows})}];
  assert.equal(createHash("sha256").update(JSON.stringify(input)).digest("hex"),recording.inputHash);
});

test("the published PDF must match the selected edition byte for byte", async () => {
  let calls = 0;
  await assert.rejects(
    readPaper({
      fetchImpl: async (url, init) => {
        assert.equal(url, paperUrl);
        assert.equal(init.redirect, "error");
        calls++;
        return new Response("%PDF-1.4 different edition");
      },
    }),
    /digest/,
  );
  assert.equal(calls, 1);
  await assert.rejects(readPaper({ fetchImpl: async () => new Response(Buffer.alloc(266144)) }), /size/);
});
test("only public assets and case data are available, and the API key stays private", async (t) => {
  const { get } = await lab(t, { hosted: true, key: fake });
  const study = await (await get("/api/study")).json();
  assert.equal(study.rows.length, 20);
  assert.equal(study.rows[17].country, "Belgium");
  assert.equal(study.tableHash, tableHash);
  assert.equal(study.local, false);
  assert.equal(study.gemini, true);
  assert.equal(study.hash, paperHash);
  assert.ok(!JSON.stringify(study).includes(fake));
  for (const url of ["/", "/app.js", "/app.css", "/adaptive.svg", "/healthz"]) {
    const res = await get(url);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.ok(!(await res.text()).includes(fake));
  }
  for (const url of [
    "/server.mjs",
    "/api/run",
    "/.env",
    "/api/serve",
    "/examples/debt/files/check_range.py",
  ])
    assert.equal((await get(url)).status, 404);
});
test("hosted browser input cannot supply credentials, request other papers or issue raw CLI commands", async (t) => {
  let calls = 0;
  const block = () => {
    calls++;
    throw Error("unexpected");
  };
  const { post } = await lab(t, { hosted: true, key: fake, loadPaper: block, compare: block });
  for (const body of [{ key: fake, hash: paperHash }, { url: paperUrl }, { hash: "different" }])
    assert.equal((await post("/api/read", body)).status, 400);
  for (const body of [
    { approved: false, endpoint: 49 },
    { approved: true, endpoint: "49" },
    { approved: true, endpoint: 50 },
    { approved: true, endpoint: 49, command: "import" },
    { approved: true, endpoint: 49, file: "custom.csv" },
  ])
    assert.equal((await post("/api/run", body)).status, 400);
  assert.equal(
    (await post("/api/run", { approved: true, endpoint: 49 }, { origin: "https://other.example" })).status,
    403,
  );
  assert.equal((await post("/api/read", { hash: paperHash }, { "X-Adaptive": "other" })).status, 415);
  assert.equal(calls, 0);
});
test("a read cannot run any code, an approved run only receives a numeric endpoint", async (t) => {
  let reads = 0,
    runs = 0;
  const { post } = await lab(t, {
    maxReads: 1,
    loadPaper: async () => Buffer.from("test document"),
    provider: async ({ pdf, table, key }) => {
      assert.equal(key, fake);
      assert.equal(pdf.toString(), "test document");
      assert.match(table, /47,Belgium,25,/);
      reads++;
      return { endpoint: 49 };
    },
    compare: async (args) => {
      assert.deepEqual(Object.keys(args).sort(), ["cli", "endpoint", "signal"]);
      assert.equal(args.endpoint, 47);
      runs++;
      return { ok: true };
    },
  });
  assert.equal((await post("/api/read", { hash: paperHash })).status, 503);
  const reply = await (await post("/api/read", { hash: paperHash, key: fake })).json();
  assert.equal(reply.proposal.endpoint, 49);
  assert.equal(reply.source.paperHash, paperHash);
  assert.ok(!JSON.stringify(reply).includes(fake));
  assert.equal(runs, 0);
  assert.equal((await post("/api/read", { hash: paperHash, key: fake })).status, 429);
  assert.equal((await post("/api/run", { endpoint: 47, approved: true })).status, 200);
  assert.equal(reads, 1);
  assert.equal(runs, 1);
});
test("missing source or unavailable provider produces a visible error without automatic fallback", async (t) => {
  for (const missing of [true, false]) {
    const { post } = await lab(t, {
      key: fake,
      loadPaper: async () => {
        if (missing) throw Error(fake);
        return Buffer.from("pdf");
      },
      provider: async () => {
        throw Error(fake);
      },
    });
    const res = await post("/api/read", { hash: paperHash });
    assert.equal(res.status, missing ? 503 : 502);
    const body = await res.text();
    assert.ok(!body.includes(fake));
    assert.ok(!body.includes('"proposal"'));
  }
});
test(
  "actual CLI reports travel through the HTTP approval boundary",
  { skip: !process.env.ARE_CLI },
  async (t) => {
    const { post } = await lab(t, { cli: resolve(process.env.ARE_CLI) });
    const res = await post("/api/run", { approved: true, endpoint: 47 });
    assert.equal(res.status, 200);
    const a = await res.json();
    assert.equal(a.changed.variation.value, "47");
    assert.equal(a.changed.readings[0].rawDelta, "0.3236");
    assert.equal(a.baseline.readings[0].raw, "-0.0222");
    assert.deepEqual(JSON.parse(a.reports.json).attempts, [a.baseline, a.changed]);
  },
);
