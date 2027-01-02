// Five independent, live API readings of the selected public case. No retries.
// Never send the scoring key to the server. Run only a previously reviewed edit.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {score} from './bench.mjs';
import {labels,studies} from './bench-cases.mjs';
import {apiProtocolHash,hash,makeInput} from './reviewer.mjs';
import {verifyRecord} from './cli.mjs';
import {liveExample as example} from './policy.mjs';

const url=new URL(process.env.ADAPTIVE_URL);
if(url.protocol!=='https:'||!process.argv.includes('--live'))throw Error('Set ADAPTIVE_URL to the HTTPS server and explicitly select --live.');
const dir='.build/hosted-'+Date.now();
await mkdir(dir,{recursive:true});
const status=await (await fetch(new URL('/api/status',url))).json();
assert.equal(status.provider,'Gemini API');
assert.equal(hash(status.example),hash(example));
async function post(path,data) {
  const res=await fetch(new URL('/api/'+path,url),{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json','X-Adaptive':'review'},body:JSON.stringify(data),signal:AbortSignal.timeout(85000)});
  if(!res.ok)throw Error(path+' HTTP '+res.status);
  return res.json();
}
const records=[];
const cases=process.argv.includes('--controls-only')?[1,2]:[0,0,0,0,0,1,2];
const starts=[];
for(const [i,caseIndex] of cases.entries()){
  // The server uses a rolling window, including the requests after trial five.
  if(i>=4)await wait(Math.max(0,63000-(Date.now()-starts[i-4])));
  const study=caseIndex?studies[caseIndex]:example, label=labels[caseIndex], now=Date.now();
  starts.push(now);
  const trial={trial:i+1,case:label.id,startedAt:new Date().toISOString()};
  let id;
  try{
    const r=await post('review',{mode:'live',study:caseIndex?study:undefined});
    id=r.id;
    delete r.id;
    trial.review=r;
    assert.equal(r.provider,'Gemini API');
    assert.equal(r.protocolHash,apiProtocolHash);
    assert.equal(r.inputHash,hash(makeInput(study)));
    Object.assign(trial,score(study,label,r.flags));
    if(!caseIndex && r.eligible[0] && score(study,label,[r.flags[0]]).outcome==='hit'){
      const {id:baseId,...baseline}=await post('original',{id,index:0});
      assert.equal(baseId,id);
      trial.baseline=baseline;
      if(baseline.verdict)throw Error(baseline.verdict);
      const {id:reportId,...report}=await post('patch',{id,index:0});
      assert.equal(reportId,id);
      trial.report=report;
      verifyRecord({review:r,index:0,baseline,report});
      trial.verified=true;
    }
  }catch(e){trial.error=e.message.slice(0,150);}
  finally{if(id)await post('reject',{id}).catch(()=>{});}
  trial.ms=Date.now()-now;
  records.push(trial);
  console.log(dir,i+1,label.kind,trial.outcome,trial.verified,trial.report?.delta,trial.ms,trial.error??'');
  await writeFile(dir+'/trials.json',JSON.stringify(records,null,2)+'\n');
  if(trial.error?.includes('HTTP 429')||trial.baseline?.verdict)break;
}
