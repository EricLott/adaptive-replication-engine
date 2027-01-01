// Assemble recorded benchmark evidence or validate the committed copy offline.
// No review requests, external processes, or execution of suggested patches.
import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {studies, labels} from './bench-cases.mjs';
import {score, summarize} from './bench.mjs';
import {hash, makeInput, protocolHash, apiProtocolHash, schema} from './reviewer.mjs';
import {example, validateStudy, assess} from './policy.mjs';

const {values:{check}} = parseArgs({options:{check:{type:'boolean'}}});
const output = new URL('./benchmark.json',import.meta.url);
const read = async file => JSON.parse(await readFile(file,'utf8'));
async function loadRun() {
  const dir = new URL('../.build/blind-run/',import.meta.url);
  const names = (await readdir(dir)).filter(f => /^\d+\.json$/.test(f)).sort();
  const trials = await Promise.all(names.map((name,i) => {
    assert.equal(name,String(i+1).padStart(3,'0')+'.json');
    return read(new URL(name,dir));
  }));
  return {report:await read(new URL('report.json',dir)),trials};
}

function fields(value, expected) {
  assert.deepEqual(Object.keys(value).sort(),[...expected].sort(),'Unexpected evidence fields');
}
function timestamp(value) {
  assert.equal(new Date(value).toISOString(),value);
  return Date.parse(value);
}
function checkReview(review, report, trial) {
  fields(review,['provider','model','flags','usage','ms','recordedAt','inputHash','protocolHash','studyHash']);
  assert.equal(review.provider,report.provider);
  assert.match(review.model,/^[a-zA-Z0-9._-]{1,120}$/);
  assert.equal(review.protocolHash,review.provider==='Gemini API'?apiProtocolHash:protocolHash);
  assert.equal(review.studyHash,trial.studyHash);
  assert.equal(review.inputHash,trial.inputHash);
  const end = timestamp(review.recordedAt);
  assert(end >= timestamp(trial.startedAt) && end <= timestamp(report.finishedAt));
  assert(Number.isSafeInteger(review.ms) && review.ms >= 0 && review.ms <= trial.latencyMs);
  assert(Math.abs(end-timestamp(trial.startedAt)-trial.latencyMs)<1000);
  for (const [key,n] of Object.entries(review.usage)) {
    assert(['input_tokens','output_tokens','total_tokens'].includes(key));
    assert(Number.isSafeInteger(n) && n >= 0);
  }
  assert(Array.isArray(review.flags) && review.flags.length<=3);
  for (const flag of review.flags) {
    fields(flag,schema.properties.flags.items.required);
    assert(Number.isSafeInteger(flag.line));
    assert(Number.isFinite(flag.confidence) && flag.confidence>=0 && flag.confidence<=1);
    for (const [key,v] of Object.entries(flag)) {
      if (key==='line' || key==='confidence') continue;
      assert(typeof v==='string' && v.trim() && v.length<=2000);
      assert(!/[\u0000\u202a-\u202e\u2066-\u2069]|(?:^|[\s"'=])(?:[a-z]:[\\/]|[/\\]{2}|\/[a-z][\w.-]*\/)|AIza[\w-]{25}|Bearer\s|PRIVATE KEY|gh[pousr]_/i.test(v),
        'Review may contain a private path, token or unsafe character');
    }
  }
}

function verify({report,trials}) {
  const {startedAt,finishedAt,provider,concurrency,stopReason,actualCostUSD,costNote,...summary} = report;
  const local = provider==='Antigravity CLI';
  assert(local || provider==='Gemini API');
  assert.equal(concurrency,local?2:1);
  assert.equal(actualCostUSD,null);
  assert.equal(costNote,local?'The CLI does not return a bill. Check subscription usage separately.':
    'Requires a declared free-tier project. Actual charges are unavailable from review responses.');
  assert(timestamp(startedAt)<=timestamp(finishedAt));
  assert.deepEqual(summary,summarize(trials));
  assert(trials.length>0 && trials.length<=summary.planned);
  assert(stopReason===null ? trials.length===summary.planned :
    ['HTTP 401','HTTP 403','HTTP 429','Missing executable'].includes(stopReason) &&
    trials.some(t=>t.error===stopReason));

  const checks = trials.map((trial,i)=>{
    const j = i % studies.length, raw = studies[j], label = labels[j];
    const study = label.kind==='real'?example:validateStudy(raw);
    assert.deepEqual(study,raw);
    const {review,latencyMs,startedAt:time,...rest} = trial;
    assert(timestamp(time)>=timestamp(startedAt) && timestamp(time)<=timestamp(finishedAt));
    assert(Number.isSafeInteger(latencyMs) && latencyMs>=0);
    const base = {trial:i+1,repeat:1+Math.floor(i/studies.length),id:label.id,kind:label.kind,
      studyHash:hash(raw),inputHash:hash(makeInput(raw))};
    const digest = {trial:i+1,trialHash:hash(trial),reviewHash:review?hash(review):null};
    if (review===null) {
      assert.match(rest.error,/^(HTTP \d{3}|Missing executable|Review failed or response invalid)$/);
      assert.deepEqual(rest,{...base,outcome:'error',error:rest.error});
      return {...digest,flags:[]};
    }
    checkReview(review,report,trial);
    assert.deepEqual(rest,{...base,...score(raw,label,review.flags)});
    const {eligible,reasons} = assess(study,review);
    const flags = review.flags.map((f,k)=>({
      line:f.line, matchesTarget:score(raw,label,[f]).outcome==='hit',
      eligible:eligible[k], reason:reasons[k] || null,
    }));
    return {...digest,flags};
  });
  const flags = checks.flatMap(c=>c.flags);
  const extra = flags.filter(f=>!f.matchesTarget);
  return {runHash:hash({report,trials}),keyHash:hash(labels),
    note:'SHA-256 covers JSON.stringify of the parsed records. These checks identify edits and recompute the scores. They do not establish provider authenticity or scientific validity.',
    scope:'An extra flag does not match the prespecified patch. Extra flags on positive cases remain unadjudicated. Eligibility checks patch syntax and source references only. The benchmark did not execute patches.',
    totalFlags:flags.length, targetFlags:flags.length-extra.length,
    eligibleTargetFlags:flags.filter(f=>f.matchesTarget && f.eligible).length,
    extraFlags:extra.length, eligibleExtraFlags:extra.filter(f=>f.eligible).length,
    trialsWithExtras:checks.filter(c=>c.flags.some(f=>!f.matchesTarget)).length,checks};
}

const run = check ? await read(output) : await loadRun();
const {report,trials} = run;
const validation = verify(run);
const artifact = {report,trials,validation};
if (check) assert.deepEqual(run,artifact,'Recorded review evidence or scoring changed');
else await writeFile(output,JSON.stringify(artifact,null,2)+'\n');
console.log(check?'Verified':'Wrote','audit/benchmark.json',report.overall,
  {totalFlags:validation.totalFlags,eligibleTargetFlags:validation.eligibleTargetFlags,
    extraFlags:validation.extraFlags,eligibleExtraFlags:validation.eligibleExtraFlags,
    trialsWithExtras:validation.trialsWithExtras});
