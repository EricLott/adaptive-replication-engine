import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { studies, labels } from './bench-cases.mjs';
import { hash, makeInput, review } from './reviewer.mjs';

const repeats = 3, planned = studies.length * repeats;
const compact = line => line.replace(/\s+/g, '');
export function score(study, label, flags) {
  if (label.kind === 'clean') return { outcome: flags.length ? 'falseAlarm' : 'trueNegative' };
  const original = study.code.split(/\r?\n/)[label.line - study.firstLine];
  const located = flags.filter(f => f.file === study.file && f.line === label.line);
  const hit = located.some(f => f.claim.trim() && study.paper.includes(f.claim) &&
    compact(f.before) === compact(original) && compact(f.after) === compact(label.corrected));
  return { outcome: hit ? 'hit' : 'miss', located: located.length > 0 };
}

function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const mean = values.reduce((a,b) => a+b,0) / values.length;
  return { mean, variance: values.reduce((a,b) => a+(b-mean)**2,0)/values.length,
    median: (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)])/2,
    p95: sorted[Math.ceil(sorted.length*0.95)-1] };
}
function aggregate(rows) {
  const count = name => rows.filter(row => row.outcome === name).length;
  const hits=count('hit'), misses=count('miss'), falseAlarms=count('falseAlarm'), trueNegatives=count('trueNegative');
  const valid = rows.filter(row => row.review);
  const usage = valid.map(row => row.review.usage).filter(u =>
    Number.isSafeInteger(u?.input_tokens) && Number.isSafeInteger(u?.output_tokens));
  return {
    attempted: rows.length, completed: valid.length, errors: count('error'),
    located: rows.filter(r => r.located).length, hits, misses, falseAlarms, trueNegatives,
    hitRate: hits+misses ? hits/(hits+misses) : null,
    falseAlarmRate: falseAlarms+trueNegatives ? falseAlarms/(falseAlarms+trueNegatives) : null,
    successVariance: stats(valid.map(row => Number(['hit','trueNegative'].includes(row.outcome))))?.variance ?? null,
    latencyMs: stats(valid.map(row => row.latencyMs)),
    usageCoverage: usage.length,
    inputTokens: usage.length ? usage.reduce((sum,u) => sum + u.input_tokens, 0) : null,
    outputTokens: usage.length ? usage.reduce((sum,u) => sum + u.output_tokens, 0) : null,
  };
}
export function summarize(rows) {
  return {
    planned, unattempted: planned-rows.length, repeats,
    scoring: 'A hit needs the exact file, line, manuscript quote and expected full-line change ignoring whitespace. Any flag on a clean script counts as one false alarm. Errors are separate. No execution verdict is inferred.',
    statistics: 'Latency and population variance use completed reviews. Success is a hit or a clean abstention. See per-case variance for repeatability. Token totals cover only reviews with both counts.',
    models: [...new Set(rows.filter(r=>r.review).map(r=>r.review.model))],
    protocolHashes: [...new Set(rows.filter(r=>r.review).map(r=>r.review.protocolHash))],
    overall: aggregate(rows),
    byKind: Object.fromEntries(['real','planted','clean'].map(kind => [kind,aggregate(rows.filter(r=>r.kind===kind))])),
    byCase: Object.fromEntries(labels.map(({id}) => [id,aggregate(rows.filter(r=>r.id===id))])),
  };
}

async function main() {
  const {values} = parseArgs({options:{out:{type:'string'},antigravity:{type:'boolean',default:false}}});
  const local = values.antigravity, concurrency = local ? 2 : 1;
  if (planned > 24 || labels.length !== studies.length) throw Error('Invalid trial count. Limit is 24.');
  if (!local && (!process.env.GEMINI_API_KEY || process.env.ADAPTIVE_FREE_TIER !== '1'))
    throw Error('Use a free-tier project with GEMINI_API_KEY and ADAPTIVE_FREE_TIER=1 or use --antigravity.');
  const root = resolve(import.meta.dirname,'../.build');
  const out = values.out ? resolve(values.out) : resolve(root,'bench-'+Date.now());
  const child = relative(root,out);
  if (!child || isAbsolute(child) || child.split(sep).includes('..')) throw Error('Use a new directory under .build.');
  await mkdir(dirname(out),{recursive:true});
  await mkdir(out);
  const save = (file,data) => writeFile(resolve(out,file),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  const startedAt = new Date().toISOString(), rows = [];
  let cursor = 0, stopReason = null;
  async function worker() {
    while (!stopReason && cursor < planned) {
      const i = cursor++, index = i % studies.length;
      const study = studies[index], label = labels[index];
      const row = {trial:i+1,repeat:1+Math.floor(i/studies.length),id:label.id,kind:label.kind,
        startedAt:new Date().toISOString(),studyHash:hash(study),inputHash:hash(makeInput(study))};
      const start = Date.now();
      try {
        const result = await review(study,{local});
        row.review = result;
        Object.assign(row,score(study,label,result.flags));
      } catch (error) {
        const status = error.status ?? Number(error.message?.match(/HTTP (\d{3})/)?.[1]);
        row.review = null;
        row.outcome = 'error';
        row.error = Number.isInteger(status) ? 'HTTP '+status :
          error.code === 'ENOENT' ? 'Missing executable' : 'Review failed or response invalid';
        if ([401,403,429].includes(status) || error.code === 'ENOENT') stopReason = row.error;
      }
      row.latencyMs = Date.now()-start;
      await save(String(i+1).padStart(3,'0')+'.json',row);
      rows.push(row);
      console.log('['+row.trial+'/'+planned+']',row.id,row.repeat,row.outcome,row.latencyMs+' ms',row.error??'');
    }
  }
  await Promise.all(Array.from({length:concurrency},worker));
  rows.sort((a,b)=>a.trial-b.trial);
  const report = {startedAt,finishedAt:new Date().toISOString(),provider:local?'Antigravity CLI':'Gemini API',
    concurrency,stopReason,actualCostUSD:null,
    costNote:local?'The CLI does not return a bill. Check subscription usage separately.':
      'Requires a declared free-tier project. Actual charges are unavailable from review responses.',
    ...summarize(rows)};
  await save('report.json',report);
  console.log(out,report.overall);
  if (stopReason || report.overall.errors) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
