import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {apiProtocolHash,makeInput,hash} from '../reviewer.mjs';
import {validateStudy,assess} from '../policy.mjs';
import {verifyRecord} from '../cli.mjs';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
export const freeze=JSON.parse(read('freeze.json'));
const inputs=read('cases.json');
assert.equal(hash(inputs),freeze.casesSHA256);
export const cases=JSON.parse(inputs);
assert.equal(cases.length,10);
assert.equal(new Set(cases.map(x=>x.id)).size,10);
assert.equal(cases.filter(x=>x.kind==='clean').length,5);
const strip=s=>s.replace(/\s/g,'');
export function grade(item,r) {
  const study=validateStudy(item.study),key=item.target;
  assert.equal(r.mode,'live');
  assert.equal(r.provider,'Gemini API');
  assert.equal(r.model,freeze.model);
  assert.equal(r.protocolHash,freeze.apiProtocolHash);
  assert.equal(hash(study),r.studyHash);
  assert.equal(hash(makeInput(study)),r.inputHash);
  assert.ok(!('id' in r));
  assert.deepEqual(assess(study,r).eligible,r.eligible);
  const [first]=r.flags;
  if(!key)return first?'false alarm':'clean';
  if(!first)return 'miss';
  return first.line===key.line&&first.file===study.file&&strip(first.after)===strip(key.after)?'exact':'different';
}
// Prior review authorizes these equivalent expressions for arithmetic only.
// Only an exact first edit earns the strict score defined in design.md.
export function approved(item,r){
  if(grade(item,r)==='exact')return true;
  const extra={B57:[[1,'gap <- abs(right - left)'],[1,'gap <- abs(left - right)']],
    M24:[[1,'result <- sum(transmission * area) / sum(area)']],
    H69:[[1,'power <- 0.8 * (signal - dark)']]};
  const [first]=r.flags;
  return !!first&&!!extra[item.id]?.some(([n,line])=>n===first.line&&strip(line)===strip(first.after));
}

export function summarize(rows){
  assert.equal(rows.length,cases.length);
  let exact=0,clean=0,misses=0,falseAlarms=0,errors=0,executionErrors=0,extra=0,baseline=0,matched=0,material=0,rechecked=0,input=0,output=0;
  const ms=[];
  for(const [i,row] of rows.entries()){
    const item=cases[i];
    assert.equal(row.id,item.id);
    if(!row.review){assert.ok(row.error);errors++;continue;}
    const outcome=grade(item,row.review);
    if(outcome==='exact')exact++;
    else if(outcome==='clean')clean++;
    else if(outcome==='false alarm')falseAlarms++;
    else misses++;
    if(row.error)executionErrors++;
    extra+=Math.max(0,row.review.flags.length-1);
    ms.push(row.review.ms);
    input+=row.review.usage.input_tokens;
    output+=row.review.usage.output_tokens;
    if(row.evidence){
      assert.deepEqual(row.evidence.review,row.review);
      const {base,report}=verifyRecord(row.evidence,validateStudy(item.study));
      if(!base.verdict)baseline++;
      if(row.rechecked)rechecked++;
      if(report?.patched){
        assert.ok(approved(item,row.review));
        if(!base.verdict&&Math.abs(report.patched.value-item.target.value)<=item.study.tolerance)matched++;
        if(Math.abs(report.delta)>=item.study.material)material++;
      }
    }
    console.log(item.id,outcome,row.evidence?.baseline.original.value,row.evidence?.report?.patched?.value,row.review.ms,row.error??'');
  }
  ms.sort((a,b)=>a-b);
  const average=ms.reduce((a,b)=>a+b,0)/ms.length;
  return {attempts:rows.length,exact,clean,strict:exact+clean,misses,falseAlarms,errors,executionErrors,
    extra,baseline,matched,material,rechecked,modelMs:{mean:average,median:(ms[Math.floor((ms.length-1)/2)]+ms[Math.floor(ms.length/2)])/2,
    min:ms[0],max:ms.at(-1),variance:ms.reduce((s,v)=>s+(v-average)**2,0)/ms.length},
    input,output,estimatedUsd:(input*0.25+output*1.5)/1e6};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const rows=JSON.parse(process.argv[2]?readFileSync(process.argv[2],'utf8'):read('results.json'));
  console.log(summarize(rows));
}
