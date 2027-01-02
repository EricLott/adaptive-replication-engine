import {readFileSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {assess,compile,example,liveExample,proposal,validateStudy} from './policy.mjs';
import {hash,review,makeInput} from './reviewer.mjs';
import {original,applyApproved,baseline,compare} from './engine.mjs';

const pinned=[example,liveExample];
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const save=(file,data)=>{
  if(file)writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  else console.log(JSON.stringify(data,null,2));
};
function studyFor(input,studyHash) {
  const digest=input===undefined?studyHash:hash(input);
  const known=pinned.find(s=>hash(s)===digest);
  if(known&&(input===undefined||typeof input==='object'))return known;
  if(input===undefined)throw Error('Supply the reviewed study with --study FILE.');
  return validateStudy(input);
}
function checkedReview(study,r) {
  if(!Array.isArray(r?.flags))throw Error('Expected a saved review.');
  if(r.studyHash!==hash(study)||r.inputHash!==hash(makeInput(study)))throw Error('Study differs from the reviewed input.');
  return assess(study,r);
}
function checkOutput(run,script) {
  if(run.script!==script||!Number.isInteger(run.exit)||typeof run.stdout!=='string'||typeof run.stderr!=='string')
    throw Error('The saved script or process log does not match the calculation.');
  const text=run.stdout.trim();
  const value=run.exit===0&&/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)?Number(text):NaN;
  if(run.value!==(Number.isFinite(value)?value:null))throw Error('An output does not match the logged number.');
}
function inspect(record,input) {
  const {review:r,index,report}=record;
  const study=studyFor(input===undefined?record.study:input,r?.studyHash);
  if(record.study!==undefined&&hash(record.study)!==hash(study))throw Error('The exported input differs from the study.');
  const review=checkedReview(study,r);
  const run=report?.original??record.baseline?.original;
  if(!run)throw Error('No execution evidence. Run the original before verifying this review.');
  checkOutput(run,compile(study).script);
  const base=baseline(study,run);
  if(record.baseline!==undefined&&hash(record.baseline)!==hash(base))throw Error('Baseline evidence mismatch.');
  if(index===null&&report===null&&r.flags.length===0)return {study,result:{review,index,base,report}};
  if(!Number.isSafeInteger(index)||!review.eligible[index])throw Error('Source or proposal mismatch.');
  const change=proposal(study,r.flags[index]);
  if(!base.verdict) {
    if(!report?.patched)throw Error('Missing patched execution.');
    checkOutput(report.patched,change.script);
  }
  const calculated=base.verdict?base:compare(study,base,change,report.patched);
  if(!report||hash(report)!==hash(calculated))throw Error('The evidence does not match the comparison.');
  return {study,result:{review,index,base,report}};
}
export function verifyRecord(record,study) {
  return inspect(record,study).result;
}
function matchOutput(label,saved,fresh) {
  if(!Number.isFinite(fresh.value))throw Error('The isolated '+label+' rerun failed. Check the R worker and study.');
  if(['exit','value','stdout','stderr'].some(key=>saved[key]!==fresh[key]))
    throw Error('The isolated '+label+' output differs from the saved evidence.');
}
export async function rerunRecord(record,input) {
  // Rebuild scripts from the validated source and selected edit. Never run saved scripts.
  const {study,result}=inspect(record,input);
  const {review,index,base,report}=result;
  const fresh=await original(study);
  matchOutput('original',base.original,fresh.original);
  if(!report?.patched)return {review,index,base:fresh,report:report?fresh:null};
  const paired=await applyApproved(study,review.flags[index],fresh);
  matchOutput('patched',report.patched,paired.patched);
  if(!Number.isFinite(paired.delta)||paired.delta!==report.delta||paired.verdict!==report.verdict)
    throw Error('The isolated rerun differs from the saved comparison.');
  return {review,index,base:fresh,report:paired};
}
async function main(){
  const {values:v,positionals:[command]}=parseArgs({allowPositionals:true,options:{
    study:{type:'string'},out:{type:'string'},review:{type:'string'},approve:{type:'string'},antigravity:{type:'boolean'},
    rerun:{type:'boolean'}
  }});
  if(v.rerun&&command!=='verify')throw Error('Use --rerun only with verify.');
  const input=v.study?read(v.study):undefined;
  if(command==='verify'){
    const saved=read(v.review||new URL('./replay.json',import.meta.url));
    const {base,report}=v.rerun?await rerunRecord(saved,input):verifyRecord(saved,input);
    const status=v.rerun?'Independent R rerun matched.':'Integrity check only. Saved records agree. No R code ran.';
    console.log(status,report?.verdict??base.verdict??'Original only. No change proposed.',report?.delta??'');
    return;
  }
  const r=(command==='run'||command==='original')&&v.review?read(v.review):undefined;
  const study=studyFor(input,r?.studyHash??hash(liveExample));
  if(command==='review'){
    if(v.study&&v.antigravity)throw Error('Custom studies require the Gemini API.');
    return save(v.out,await review(study,{local:v.antigravity}));
  }
  if(command==='original'&&!v.review)return save(v.out,await original(study));
  if(r===undefined)throw Error('Use review, original [--review FILE], run --review FILE [--approve INDEX], or verify [--review FILE] [--rerun].');
  const checked=checkedReview(study,r);
  if(command==='original'){
    if(r.flags.length||v.approve!==undefined)throw Error('Use original --review only for a review with no proposed changes.');
    const base=await original(study);
    save(v.out,{study,review:r,index:null,baseline:base,report:null});
    if(base.verdict)process.exitCode=1;
    return;
  }
  if(v.approve===undefined)return save(v.out,checked);
  const index=Number(v.approve);
  if(!Number.isSafeInteger(index)||!checked.eligible[index])throw Error('Unsupported edit. Needs human review.');
  const base=await original(study);
  const report=base.verdict?base:await applyApproved(study,r.flags[index],base);
  if(v.out)console.log(report.verdict,report.original?.value,report.patched?.value,report.delta,report.reason);
  save(v.out,{study,review:r,index,baseline:base,report});
  if(!Number.isFinite(report.delta))process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
