const $ = (s) => document.querySelector(s);
const main = $("main");
const error = $("#error");
const titles = ["Study", "Gemini review", "Original", "Patch", "Evidence"];
const state = {};
const staticReplay = document.documentElement.hasAttribute("data-replay");
let busy = false;
$("#help").onclick = () => $("#guide").showModal();

// All paper, model, and process strings enter the document as plain text.
function el(tag, cls = "", ...content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...content.filter((v) => v != null));
  return node;
}
const div = (cls, ...content) => el("div", cls, ...content);
const p = (...content) => el("p", "", ...content);
const small = (...content) => el("p", "small", ...content);
const kicker = (text) => div("kicker", text);
const heading = (v) => el("h1", "", v);
const sub = (v) => el("h2", "", v);
const pre = (v, cls = "") => el("pre", cls, String(v ?? ""));
const details = (name, ...content) => el("details", "", el("summary", "", name), ...content);
function btn(label, action, cls = "plain") {
  const b = el("button", cls, label);
  b.type = "button";
  b.onclick = action;
  return b;
}
function link(label, href) {
  const a = el("a", "", label + " ↗");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function show(step, ...nodes) {
  error.hidden = true;
  const clean=step>0 && state.review?.flags.length===0;
  $("#steps").replaceChildren(...titles.flatMap((title, n) => {
    if (clean && n===3) return [];
    const item = el("li", n < step ? "done" : "", el("span", "", n < step ? "✓" : String(n+1)), title);
    if (n === step) item.setAttribute("aria-current", "step");
    if(clean&&n===4&&n>=step) item.querySelector("span").textContent="4";
    return [item];
  }));
  main.replaceChildren(...nodes);
  main.focus({preventScroll:true});
  window.scrollTo({top:0, behavior:"instant"});
}
function warn(message) {
  error.textContent = message;
  error.hidden = false;
  error.scrollIntoView({block:"nearest"});
}
async function api(endpoint, data) {
  const res = await fetch("/api/" + endpoint, data == null ? {cache:"no-store"} : {
    method:"POST", headers:{"Content-Type":"application/json","X-Adaptive":"review"},
    body:JSON.stringify(data)
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload) throw Error(payload?.error || "The server could not complete this step. Check the connection and retry.");
  return payload;
}

const pinned = (study) => study===state.status.example || study===state.status.replayStudy;
function sources(study) {
  const lines = study.code.split("\n");
  const code = lines.map((line,i) => line.trim() ? String(study.firstLine+i).padStart(4)+"   "+line : "")
    .join("\n").replace(/\n{3,}/g,"\n    …\n");
  const primary = pinned(study);
  return div("sources",
    details(primary ? "Claim and methods" : "Published text", ...study.paper.split("\n\n").map((part,i)=>i?p(part):el("blockquote","",part)),
      primary ? p(link("Correction", "https://doi.org/10.1073/pnas.2320514120")," · ",link("Supplement, Fig. S2","https://pmc.ncbi.nlm.nih.gov/articles/instance/7430997/bin/pnas.2006853117.sapp.pdf")) : null),
    details(study.file, pre(code), primary && study.source?.startsWith("https://github.com/") ? link("Open source file",study.source+"#L337-L364") : null),
    details("Input data · " + (study.csv.trim().split(/\r?\n/).length-1) + " rows",
      primary ? p("Adaptive prepared country means from 1,892 archived country-days and added population weights. The table uses saved lockdown dates and country codes. The original script joins by name.") : null, pre(study.csv)),
    details("Comparison rules", p(study.metric+" · published "+study.expected+" ± "+study.tolerance),
      p("Material change threshold · "+study.material+(primary ? " percentage point" : " in the selected units"))));
}

function home(message) {
  const {provider, replay, example} = state.status;
  state.study = example;
  state.review = state.original = state.report = null;
  const cover = $("#cover").content.cloneNode(true);
  const wind = cover.querySelector("#wind");
  for (let i=0; i<26; i++) {
    const path = document.createElementNS("http://www.w3.org/2000/svg","path");
    path.setAttribute("d","M-20 "+(125+i)+" C140 "+(96+i*1.8)+" 208 "+(188-i*4)+" 330 "+(69+i*1.9)+" S475 "+(55+i*3.3)+" 620 "+(10+i*1.5));
    path.setAttribute("stroke",i%5 === 0 ? "#b6e5ff" : "#8ec5ff");
    wind.append(path);
  }
  const card = el("article","box case", cover, div("pad", sub("COVID-19 lockdowns cause global air pollution declines"),
    small("Venter et al. · ",link("2020 paper","https://doi.org/10.1073/pnas.2006853117"),"  /  ",link("2023 correction","https://doi.org/10.1073/pnas.2320514120")),sources(example)));
  const controls = div("start", kicker(staticReplay ? "Recorded replay  /  Air quality" : "Replication lab  /  Air quality"),
    heading("Does the code support the claim?"),
    p("The corrected paper reports a 60% drop in nitrogen dioxide. ",staticReplay ?
      "Inspect Gemini’s recorded review, the proposed edit and both saved R outputs." :
      "Ask Gemini to compare the wording, methods, figure label and R code. It can propose an alternative calculation or leave the code unchanged."),
    small(staticReplay ? "The recorded test ran two R expressions on prepared country averages. It skipped the weather model and confidence intervals." :
      "This test runs two R expressions on prepared country averages. It skips the weather model and confidence intervals."),
    message ? p(message) : null);
  if (provider) controls.append(btn("Review with Gemini →", ()=>review("live"),"primary big"),
    small("Live via "+provider+" · You decide whether to run a patch."));
  if (replay) controls.append(btn("View recorded replay →",staticReplay ? openRecording : ()=>review("replay"),provider ? "plain" : "primary big"),
    small(staticReplay && state.record.review.recordedAt ? "Saved via "+state.record.review.provider+" on "+state.record.review.recordedAt.slice(0,10)+". " :
      "Earlier "+state.status.replayProvider+" review with a shorter excerpt. ","No new model call or R run."));
  if (!provider && !replay) controls.append(p("No review provider or saved replay is configured. Check your server settings."));
  if (provider === "Gemini API") controls.append(btn("Upload your own study",upload,"secondary"));
  else if (!staticReplay) controls.append(small("Uploads require a server with the Gemini API enabled."));
  show(0,div("landing",card,controls));
}

function upload() {
  const form = $("#upload").content.firstElementChild.cloneNode(true);
  form.querySelector(".plain").onclick = () => home();
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    try {
      const fields = new FormData(form);
      const study = {paper:"", file:fields.get("code").name, code:"", firstLine:1, csv:"", metric:fields.get("metric").trim()};
      for (const [key, limit, suffix] of [["paper",12,/\.(md|txt)$/i],["code",24,/\.r$/i],["csv",100,/\.csv$/i]]) {
        const file = fields.get(key);
        if (!suffix.test(file.name) || file.size > limit*1024 || !file.size)
          throw Error("Check the "+key+" file type and size. Limit "+limit+" KB.");
        study[key] = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      }
      for (const key of ["expected","tolerance","material"]) study[key] = Number(fields.get(key));
      if (study.material <= 0) throw Error("Enter a material change threshold greater than zero.");
      state.study = study;
      review("live", form);
    } catch(e) {warn(e.message);}
  };
  show(0,form);
}

const replaying = () => state.review?.mode === "replay";
const mode = () => div("mode",replaying() ? "Recorded replay · "+state.review.provider+" · earlier excerpt" : "Live session · "+state.review.provider);
async function task(step, label, action, retry, recorded = replaying()) {
  if (busy) return;
  busy = true;
  const timer = el("time","", "0 s");
  const status = div("loading box", div("spinner"),kicker(recorded ? "Recorded replay" : "Live session"),sub(label),timer,
    p(recorded ? "Reading saved evidence." : "Keep this page open. Only completed steps contribute to the report."));
  status.setAttribute("role","status");
  show(step,status);
  const start = performance.now();
  const clock = setInterval(()=>{timer.textContent = Math.floor((performance.now()-start)/1000)+" s";},1000);
  try { await action(); }
  catch(e) {retry();warn(e.message);}
  finally {busy=false;clearInterval(clock);}
}

function openRecording() {
  state.review=state.record.review;
  state.index=state.record.index;
  inspect();
}
function review(mode, form) {
  const recorded = mode === "replay";
  task(1,recorded?"Opening saved review":"Gemini is reading the study",async()=>{
    state.review = await api("review",{mode,study:form ? state.study : undefined});
    if(recorded)state.study=state.status.replayStudy;
    state.index=state.review.flags.length?0:null;
    inspect();
  },()=>form ? show(0,form) : home(),recorded);
}
function patchDiff(before, after) {
  const limit = Math.min(before.length, after.length);
  let left = 0, right = 0;
  while (left < limit && before[left] === after[left]) left++;
  while (right < limit - left && before.at(-right-1) === after.at(-right-1)) right++;
  const row = (sign,cls,line) => el("pre",cls,sign+" ",line.slice(0,left),
    el("mark","",line.slice(left,line.length-right)),line.slice(line.length-right));
  return div("diff",row("−","before",before),row("+","after",after));
}
function decision() {
  const r=state.review, flag=r.flags[state.index];
  if(!flag) return div("proposal",kicker("Gemini review"),sub("No change proposed"),
    p("Gemini found no clear discrepancy in the supplied material. This does not establish that the analysis is correct."),
    small("The original calculation can still be checked against the reported value. No patch will run."));
  // The server restores the source indentation before compiling an eligible edit.
  const eligible = r.eligible[state.index];
  const before = eligible ? state.study.code.split(/\r?\n/)[flag.line-state.study.firstLine] : flag.before;
  const after = eligible ? before.match(/^\s*/)[0]+flag.after.trim() : flag.after;
  const confidence = typeof flag.confidence === "number" ? " · Model confidence "+Math.round(100*flag.confidence)+"%" : "";
  const explanation = matchMedia("(max-width: 865px)").matches ? details("Gemini’s explanation",p(flag.explanation)) : p(flag.explanation);
  return div("proposal",kicker("Gemini proposal"+confidence),el("blockquote","",flag.claim),
    el("h3","",flag.file+" · line "+flag.line),
    patchDiff(before,after),
    small("Proposed metric · "+flag.metric),
    explanation,
    pinned(state.study) ? small("The authors disclose the observed denominator in the ",
      link("plot label",state.study.source+"#L364"),". This test compares two definitions of percent change.") : null);
}
function reset() {
  if(staticReplay) return home();
  task(1,"Closing this review",async()=>{
    await api("reject",{id:state.review.id});
    home("Review closed. No patch was applied.");
  },inspect);
}
function runLog(name,entry) {
  return details(name+" log",
    small("Process exit "+entry.exit+(entry.completedAt ? " · "+entry.completedAt : "")),
    entry.script ? el("h3","","Executed R script") : null,
    entry.script ? pre(entry.script) : null,
    el("h3","","Standard output"),pre(entry.stdout || "(empty)"),
    el("h3","","Standard error"),pre(entry.stderr || "(empty)"),
    entry.environment ? details("Runtime and limits",pre(JSON.stringify(entry.environment,null,2))) : null);
}
function inspect() {
  const {review:r,index,study,original} = state;
  const recorded=replaying(), eligible=r.eligible[index];
  const buttons=div("actions review-actions");
  const clean=!recorded && r.flags.length===0;
  if(clean)buttons.append(btn("Run original →",()=>run("original"),"primary"));
  if(eligible) buttons.append(btn(recorded?(original?"View saved comparison →":"View original record →"):
    (original?"Approve patch and run →":"Run original →"),()=>run(original?"patch":"original"),"primary"));
  buttons.append(btn(recorded?"Exit replay":r.flags.length?"Reject proposal":"Close review",reset),
    btn("Download JSON",download));
  const choice=div("choices");
  if(!original && r.flags.length>1) r.flags.forEach((f,i)=>{
    const b=btn("Flag "+(i+1),()=>{state.index=i;inspect();},"secondary");
    b.setAttribute("aria-pressed",String(index===i));
    choice.append(b);
  });
  const note = recorded ? "Saved outputs only. You can inspect each recorded stage." :
    original ? "Approval runs the visible edit on a copy with the same data." : "Run the original first. The edit needs separate approval.";
  const primary = pinned(study);
  const baseline=original ? div("baseline",kicker("Original output"),sub(fmt(original.original?.value)+(primary ? "%" : "")),
    small("Within tolerance · published "+study.expected+(primary ? "%" : "")+" ± "+study.tolerance+(primary ? " percentage points." : ".")),
    runLog("Original",original.original)) : null;
  const reason = r.reasons?.[index] || r.reason || "No supported edit. Review the source manually.";
  const side=div("box pad", kicker(primary ? "Venter et al.  /  PNAS":"Your study"),sub(study.metric),
    baseline || small("Published value · "+study.expected+(primary ? "%" : "")+" ± "+study.tolerance+(primary ? " percentage points" : "")),
    eligible ? small(note) : r.flags.length ? p(reason) : null, buttons,
    primary ? small(recorded ? "R ran" : "R runs"," the country calculation at line 346 and the population-weighted mean at line 459.") : null,
    sources(study),
    small(r.model || r.provider, Number.isFinite(r.ms) ? " · Review "+(r.ms/1000).toFixed(1)+" s" : ""));
  const title = clean ? "No discrepancy proposed" : original ? "Review the patch" : r.verdict || "Inspect Gemini’s proposal";
  show(original ? 3 : 1, div("section",mode(),heading(title),
    div("layout",div("box pad",choice,decision()),side)));
}
function run(endpoint) {
  const patch = endpoint==="patch";
  if(staticReplay) {
    if(!patch) { state.original=state.record.base;return inspect(); }
    state.report=state.record.report;
    return evidence();
  }
  const label = patch ? "Running the patched copy" : "Running the original calculation";
  task(patch?3:2,replaying()?"Reading saved output":label,async()=>{
    const result=await api(endpoint,{id:state.review.id,index:state.index});
    if(!patch) state.original=result;
    if(!patch && !state.review.flags.length) return evidence();
    if(!patch && !result.verdict && Number.isFinite(result.original?.value)) return inspect();
    state.report=result;
    evidence();
  },inspect);
}
function fmt(n) {
  if (!Number.isFinite(n)) return "—";
  const rounded=Number(n.toPrecision(6));
  return String(rounded).replace(/^-/,"−");
}
function exportRecord() {
  // A session identifier authorizes requests. Keep it out of shared evidence
  // and retain the CLI's exact record format for offline verification.
  const stripSession = record => {
    if (!record) return record;
    const {id,...evidence}=record;
    return evidence;
  };
  return {study:state.study,review:stripSession(state.review),index:state.index,
    baseline:stripSession(state.original),report:stripSession(state.report)};
}
function download() {
  const payload=exportRecord();
  const a=el("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  a.download="adaptive-evidence.json";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
// Hash the same UTF-8 bytes or compact JSON records as the R worker's host.
// This checks transport and consistency only. It never issues a verdict.
async function sha256(value) {
  const bytes=new TextEncoder().encode(typeof value==="string" ? value : JSON.stringify(value));
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(digest), x=>x.toString(16).padStart(2,"0")).join("");
}
function recheck(study,report) {
  const result=small();
  result.setAttribute("role","status");
  const check=btn("Recheck evidence locally",async()=>{
    check.disabled=true;
    result.textContent="Checking fingerprints in this browser…";
    try {
      if (!window.crypto?.subtle) throw Error("Open this page on HTTPS or localhost for a browser integrity check.");
      const {original,patched,hashes,delta}=report;
      const output=({exit,stdout,stderr})=>({exit,stdout,stderr});
      const fields={study,paper:study.paper,data:study.csv,code:study.code,originalScript:original.script,
        environment:original.environment,originalOutput:output(original)};
      if(patched) Object.assign(fields,{patch:report.patch,patchedCode:report.patchedCode,patchedScript:patched.script,
        patchedEnvironment:patched.environment,patchedOutput:output(patched)});
      const misses=[];
      for(const [key,value] of Object.entries(fields)) {
        if(value==null || !hashes?.[key] || await sha256(value)!==hashes[key]) misses.push(key);
      }
      if(misses.length) throw Error("Could not match these hashes — "+misses.join(", ")+".");
      if (Number.isFinite(delta)) {
        const same = (entry)=>entry.exit===0 && entry.stdout.trim()!=="" && Number(entry.stdout)===entry.value;
        if(!patched || !same(original) || !same(patched) || patched.value-original.value!==delta)
          throw Error("The reported change does not match the process outputs.");
      }
      result.textContent=Object.keys(fields).length+" SHA-256 hashes match."+
        (Number.isFinite(delta)?" The change equals the patched output minus the original.":"");
    } catch(e) {result.textContent=e.message;}
    finally {check.disabled=false;}
  },"secondary");
  return div("recheck",check,result);
}
function confirmDownload() {
  const input=el("input");
  input.type="file";
  input.accept=".json,application/json";
  const status=small();
  status.setAttribute("role","status");
  const check=btn("Run again in R",async()=>{
    const file=input.files[0];
    if(!file || file.size>4*1024*1024) {
      status.textContent="Choose this session’s downloaded JSON, up to 4 MB.";return;
    }
    check.disabled=true;
    const current=exportRecord(), id=state.review.id, index=state.index;
    try {
      // Only the session and chosen index leave this browser. Never execute
      // a file's contents or send an unrelated file to the server.
      let record;
      try {record=JSON.parse(await file.text());} catch {throw Error("Choose a valid JSON evidence file.");}
      if(JSON.stringify(record)!==JSON.stringify(current))
        throw Error("This file differs from the current record. No code ran. For a different session use the CLI.");
      status.textContent="Running the approved calculation again in a fresh R sandbox…";
      const result=await api("rerun",{id,index});
      if(!result.matched)throw Error("Unable to confirm these outputs.");
      status.textContent=result.calculations===2?"Fresh R executions matched both outputs and the change.":"A fresh R execution matched the original output.";
      input.disabled=true;
    } catch(e) {status.textContent=e.message;check.disabled=false;}
  },"secondary");
  return details("Verify a download in R",
    p("Choose the JSON downloaded from this session. Your file stays in this browser. Adaptive runs the reviewed calculation again on the server. One check per session."),
    el("label","","Evidence file",input),div("actions",check),status);
}
function evidence() {
  const {study}=state, clean=!state.review.flags.length;
  const r=clean?state.original:state.report;
  const isExample=pinned(study);
  const unit = isExample ? "%" : "";
  const measure=(name,n,suffix=unit)=>div("measure",kicker(name),sub((name==="Change"&&n>0?"+":"")+fmt(n)+(Number.isFinite(n)?suffix:"")));
  const panel=div("box pad", kicker(study.metric), p("Published · "+study.expected+unit+" ± "+study.tolerance+(isExample?" percentage points":"")),
    div("numbers",measure("Original",r.original?.value),
      Number.isFinite(r.delta) ? measure("Patched",r.patched?.value) : null,
      Number.isFinite(r.delta) ? measure("Change",r.delta,isExample?" pp":"") : null),
    p(clean&&!r.verdict?"The original matches the reported value within tolerance. Gemini proposed no edit. Only the original ran.":
      r.reason || "Check the execution logs and review the source before interpreting the result."),
    clean ? null : small("Material threshold · "+study.material+(isExample?" percentage point. The result covers two point-estimate expressions on prepared country averages only. The figure axis discloses an observed denominator. No weather refit or interval calculation was run.":" in the metric’s units.")),
    div("actions",btn("Download evidence ↓",download,"primary"),btn("Start over",()=>home())));
  const trail=div("box pad",sub("Execution record"));
  for(const [name,entry] of [["Original",r.original],["Patched",r.patched]]) {
    if(entry) trail.append(runLog(name,entry));
  }
  const repeatable=clean?!r.verdict:Number.isFinite(r.delta);
  if(repeatable && !replaying())trail.append(confirmDownload());
  trail.append(details("Integrity fingerprints",
    repeatable ? p("To repeat the calculation on a prepared local worker, run ",
      el("code","","node audit/cli.mjs verify --review adaptive-evidence.json --rerun"),".") : null,
    pre(JSON.stringify(r.hashes ?? {},null,2))),
    small("The local check compares hashes and arithmetic only. It cannot prove that code ran or establish scientific correctness."),
    recheck(study,r),sources(study));
  show(4,div("section",mode(),heading(clean&&!r.verdict?"Original reproduced":r.verdict || "Needs human review"),div("layout",panel,trail),
    div("box pad",decision())));
}
async function init() {
  try {
    if(staticReplay) {
      $("#guide ol").replaceChildren(
        el("li","","Open the recorded Gemini review. Compare each proposal with the paper and source."),
        el("li","","Select the proposal with a saved run and inspect the original output and tolerance."),
        el("li","","Open the comparison to see the patched output, change and both execution logs."),
        el("li","","Recheck the fingerprints in this browser or download the evidence for offline verification."));
      $("#guide p:last-child").textContent="This page only reads a saved record. Live model calls, uploads and R execution are unavailable.";
      const response=await fetch("./replay.json");
      if(!response.ok) throw Error("Recording unavailable.");
      state.record=await response.json();
      state.status={example:state.record.example,replay:true};
    } else state.status=await api("status");
    home();
  } catch {
    show(0,div("box loading",sub(staticReplay ? "Cannot open the recorded replay" : "Cannot open the replication lab"),
      p(staticReplay ? "The saved study or run record is unavailable." : "The server or study bundle is unavailable."),btn("Retry",init,"primary")));
  }
}
init();
