// Score stored responses and recheck executed comparisons without a network call.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {studies,labels} from '../bench-cases.mjs';
import {score} from '../bench.mjs';
import {hash,makeInput} from '../reviewer.mjs';
import {verifyRecord} from '../cli.mjs';
import {example,validateStudy} from '../policy.mjs';

for(const [file,order] of Object.entries({
  default:[0,0,0,0,0,1,2],'high-3072':[0,0,0,0,0,1,2],
  'high-8192':[0,0,0,0,0,1],controls:[1,2]
})){
  const rows=JSON.parse(await readFile(new URL(file+'.json',import.meta.url),'utf8'));
  assert.equal(rows.length,order.length);
  const results=[];
  let executed=0;
  for(const [i,row] of rows.entries()){
    const label=labels[order[i]],r=row.review;
    const study=label.kind==='real'?example:validateStudy(studies[order[i]]);
    assert.equal(row.trial,i+1);
    assert.equal(row.case,label.id);
    if(!r){
      assert.match(row.error,/^review HTTP (429|502)$/);
      assert.ok(!row.report&&!row.baseline&&!row.verified&&!row.outcome);
      results.push(row.error);
      continue;
    }
    assert.equal(r.mode,'live');
    assert.equal(r.provider,'Gemini API');
    assert.equal(r.inputHash,hash(makeInput(study)));
    assert.equal(r.studyHash,hash(study));
    const result=score(study,label,r.flags);
    assert.equal(result.outcome,row.outcome);
    assert.equal(result.located,row.located);
    results.push(result.outcome);
    if(row.verified||row.report||row.baseline){
      assert.equal(row.verified,true);
      assert.equal(label.kind,'real');
      assert.equal(score(study,label,[r.flags[0]]).outcome,'hit');
      verifyRecord({review:r,index:0,baseline:row.baseline,report:row.report},study);
      executed++;
    }
  }
  console.log(file,results.join(', '),{executed});
}

const download=JSON.parse(await readFile(new URL('browser.json',import.meta.url),'utf8'));
assert.equal(download.review.provider,'Gemini API');
assert.equal(download.review.mode,'live');
console.log('Browser comparison',verifyRecord(download).report.delta);
