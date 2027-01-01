import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {hash} from './reviewer.mjs';
import {compile,proposal} from './policy.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const win=process.platform==='win32';

async function run(study,script) {
  const result=await new Promise(resolve=>{
    const env=Object.fromEntries(['PATH','SystemRoot','USERPROFILE','HOME','LOCALAPPDATA','TEMP','TMP','ARE_R_ROOT']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    const args=['python3','-I','audit/worker.py'];
    const child=spawn(win?'wsl.exe':args.shift(),win?['-e',...args]:args,
      {env,cwd:root,windowsHide:true,timeout:15000,killSignal:'SIGKILL'});
    let text='';
    const fail=()=>resolve({exit:126,stdout:'',stderr:'Isolated R worker unavailable. Check Ubuntu setup and worker self-test.',environment:{}});
    child.on('error',fail);
    child.stdin.on('error',()=>{});
    child.stderr.resume();
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      if(text.length+chunk.length>524288) child.kill('SIGKILL');
      else text+=chunk;
    });
    child.on('close',code=>{
      if(code!==0)return fail();
      try{
        const data=JSON.parse(text);
        if(typeof data.stdout!=='string'||typeof data.stderr!=='string'||!data.environment||!Number.isInteger(data.exit))return fail();
        resolve(data);
      }catch{fail();}
    });
    child.stdin.end(JSON.stringify({script,csv:study.csv}));
  });
  const out=result.stdout.trim();
  const value=result.exit===0 && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(out) ? Number(out) : NaN;
  return {...result,script,value:Number.isFinite(value)?value:null,completedAt:new Date().toISOString()};
}
const outputOf=({exit,stdout,stderr})=>({exit,stdout,stderr});
export function fingerprints(study,report) {
  const {original,patched,patch}=report;
  const record={study:hash(study),paper:hash(study.paper),data:hash(study.csv),code:hash(study.code),
    originalScript:hash(original.script),environment:hash(original.environment),originalOutput:hash(outputOf(original))};
  if(patched)Object.assign(record,{patch:hash(patch),patchedCode:hash(report.patchedCode),
    patchedScript:hash(patched.script),patchedEnvironment:hash(patched.environment),patchedOutput:hash(outputOf(patched))});
  return record;
}
export function baseline(study,original) {
  const result={original,verdict:null,reason:'The original matches the published figure within tolerance. Review the patch.'};
  if(original.exit!==0||!Number.isFinite(original.value))Object.assign(result,{verdict:'Could not run',reason:'Original execution returned no finite result. Inspect the log.'});
  else if(Math.abs(original.value-study.expected)>study.tolerance)
    Object.assign(result,{verdict:'Could not reproduce original',reason:'The original result falls outside the stated tolerance. No patch was run.'});
  return {...result,hashes:fingerprints(study,result)};
}
export function compare(study,base,change,patched) {
  if(base.verdict||baseline(study,base.original).verdict)return baseline(study,base.original);
  const {code,script,...patch}=change;
  const result={...base,patch,patchedCode:code,patched};
  result.hashes=fingerprints(study,result);
  if(hash(base.hashes)!==hash(fingerprints(study,base))||result.hashes.environment!==result.hashes.patchedEnvironment||
    base.original.script!==compile(study).script||patched.script!==script)
    return {...result,verdict:'Needs human review',reason:'The input, script or runtime changed between executions.'};
  const delta=patched.value-base.original.value;
  if(patched.exit!==0||!Number.isFinite(patched.value)||!Number.isFinite(delta))
    return {...result,verdict:'Could not run',reason:'The patch produced no usable comparison. Inspect the log.'};
  const material=Math.abs(delta)>=study.material;
  return {...result,delta,verdict:material?'Confirmed change':'No material change',
    reason:material?'The change reaches the stated threshold. Interpretation still requires human review.':
    'The absolute change is smaller than the stated threshold.'};
}
export async function original(study){
  return baseline(study,await run(study,compile(study).script));
}
export async function applyApproved(study,flag,base){
  if(!base||base.verdict||baseline(study,base.original).verdict||hash(base.hashes)!==hash(fingerprints(study,base)))
    throw Error('Reproduce the original before accepting a patch.');
  const change=proposal(study,flag);
  return compare(study,base,change,await run(study,change.script));
}
