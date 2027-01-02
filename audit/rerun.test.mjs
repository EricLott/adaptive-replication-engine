import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmdirSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyRecord,rerunRecord} from './cli.mjs';
import {baseline,compare} from './engine.mjs';
import {compile,example,liveExample,proposal,validateStudy} from './policy.mjs';
import {hash,makeInput} from './reviewer.mjs';

const saved=JSON.parse(readFileSync(new URL('./replay.json',import.meta.url)));
const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url));
const withR={skip:process.env.ADAPTIVE_TEST_R!=='1'};
const study=validateStudy({
  file:'scale.R',firstLine:1,paper:'Multiply each number by three before adding them.',
  csv:'x\n1\n3\n',code:'scaled <- x * 2\nresult <- sum(scaled)',
  metric:'total',expected:8,tolerance:1,material:1
});
const flag={file:study.file,claim:study.paper,line:1,before:'scaled <- x * 2',after:'scaled <- x * 3',
  confidence:1,metric:study.metric,explanation:'Synthetic proposal for the verification test.'};
const reading=(s,flags)=>({studyHash:hash(s),inputHash:hash(makeInput(s)),flags});
// Build fully consistent synthetic logs, including fresh fingerprints for any invented values.
const log=(script,value)=>({script,stdout:value+'\n',stderr:'',exit:0,environment:{synthetic:true},value});
function record({before=8,after=12,clean=false}={}) {
  const base=baseline(study,log(compile(study).script,before));
  const change=proposal(study,flag);
  return {study:{...study},review:reading(study,clean?[]:[flag]),index:clean?null:0,baseline:base,
    report:clean?null:compare(study,base,change,log(change.script,after))};
}

test('passive CLI labels integrity only and supports the original recording',()=>{
  const text=execFileSync(process.execPath,[cli,'verify'],{encoding:'utf8',windowsHide:true});
  assert.match(text,/Integrity check only.*No R code ran/);
  assert.equal(verifyRecord(saved).report.delta,saved.report.delta);
  assert.throws(()=>verifyRecord(saved,liveExample),/differs/);
});
test('both pinned inputs resolve by exact content, including clean reviews',()=>{
  for(const s of [example,liveExample]){
    const clean={study:{...s},review:reading(s,[]),index:null,report:null,
      baseline:baseline(s,saved.report.original)};
    assert.equal(verifyRecord(clean).base.original.value,saved.report.original.value);
    assert.throws(()=>verifyRecord({...clean,study:{...s,code:s.code+'\n'}}));
  }
});
test('baseline-only records need an abstention, a real log and the reconstructed script',async()=>{
  const clean=record({clean:true});
  assert.equal(verifyRecord(clean).report,null);
  assert.throws(()=>verifyRecord({...clean,baseline:null}),/No execution evidence/);
  assert.throws(()=>verifyRecord({...clean,review:record().review}),/proposal/);
  assert.throws(()=>verifyRecord({...clean,index:0}),/proposal/);
  clean.baseline=baseline(study,log('cat(8)',8));
  await assert.rejects(rerunRecord(clean),/saved script/);
});
test('passive checks preserve mismatches and failed logs without claiming a delta',()=>{
  const outside=record({before:20});
  assert.equal(verifyRecord(outside).report.verdict,'Could not reproduce original');
  const clean=record({clean:true});
  const failed={...clean.baseline.original,exit:1,value:null,stdout:'',stderr:'Synthetic failure'};
  clean.baseline=baseline(study,failed);
  assert.equal(verifyRecord(clean).base.verdict,'Could not run');
  clean.baseline=baseline(study,{...failed,value:8});
  assert.throws(()=>verifyRecord(clean),/logged number/);
});
test('passive integrity alone cannot detect invented numbers with rebuilt fingerprints',()=>{
  assert.equal(verifyRecord(record({after:15})).report.delta,7);
  assert.equal(verifyRecord(record({before:9,clean:true})).base.original.value,9);
});
test('a fresh isolated pair reproduces the archived result using the CLI',withR,()=>{
  const text=execFileSync(process.execPath,[cli,'verify','--review',fileURLToPath(new URL('./replay.json',import.meta.url)),
    '--rerun'],{encoding:'utf8',windowsHide:true});
  assert.match(text,/Independent R rerun matched/);
  assert.ok(text.includes(String(saved.report.delta)));
});
test('fresh R rebuilds multi-line input, rechecks both numbers and rejects rehashed evidence',withR,async()=>{
  const result=await rerunRecord(record());
  assert.equal(result.report.delta,4);
  assert.ok(result.base.original.environment.workerSha256);
  await assert.rejects(rerunRecord(record({after:15})),/patched output differs/);
  await assert.rejects(rerunRecord(record({before:9,after:13})),/original output differs/);
});
test('fresh R checks an abstention without creating a patch',withR,async()=>{
  const clean=await rerunRecord(record({clean:true}));
  assert.equal(clean.report,null);
  assert.equal(clean.base.original.value,8);
  assert.ok(clean.base.original.environment.workerSha256);
  await assert.rejects(rerunRecord(record({before:9,clean:true})),/original output differs/);
});
test('original --review exports a self-contained clean record for the current pinned study',withR,t=>{
  const dir=mkdtempSync(join(tmpdir(),'adaptive-clean-'));
  const input=join(dir,'review.json'), output=join(dir,'evidence.json');
  t.after(()=>{
    for(const file of [input,output])rmSync(file,{force:true});
    rmdirSync(dir);
  });
  writeFileSync(input,JSON.stringify(reading(liveExample,[])),{flag:'wx'});
  execFileSync(process.execPath,[cli,'original','--review',input,'--out',output],{windowsHide:true});
  const data=JSON.parse(readFileSync(output));
  assert.deepEqual(data.study,liveExample);
  assert.equal(data.index,null);
  assert.equal(data.report,null);
  assert.equal(verifyRecord(data).base.original.value,saved.report.original.value);
});
