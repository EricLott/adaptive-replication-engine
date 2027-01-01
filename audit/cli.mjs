import {readFileSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {assess,example,proposal,validateStudy} from './policy.mjs';
import {hash,review,makeInput} from './reviewer.mjs';
import {original,applyApproved,baseline,compare} from './engine.mjs';

const read=file=>JSON.parse(readFileSync(file,'utf8'));
const save=(file,data)=>{
  if(file)writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  else console.log(JSON.stringify(data,null,2));
};
export function verifyRecord(record,study) {
  if(!study)study=record.study&&hash(record.study)!==hash(example)?validateStudy(record.study):example;
  if(record.study&&hash(record.study)!==hash(study))throw Error('The exported input differs from the study.');
  const {review:r,index,report}=record;
  if(r.studyHash!==hash(study)||r.inputHash!==hash(makeInput(study))||!assess(study,r).eligible[index])
    throw Error('Source or proposal mismatch.');
  const change=proposal(study,r.flags[index]);
  const base=baseline(study,report.original);
  if(record.baseline&&hash(record.baseline)!==hash(base))throw Error('Baseline evidence mismatch.');
  for(const run of [report.original,report.patched]) {
    if(run.exit!==0||!run.stdout.trim()||!Number.isFinite(run.value)||Number(run.stdout)!==run.value)
      throw Error('An output does not match the logged number.');
  }
  const calculated=compare(study,base,change,report.patched);
  if(hash(report)!==hash(calculated)||!Number.isFinite(calculated.delta))
    throw Error('The evidence does not match the comparison.');
  return {review:assess(study,r),index,base,report};
}
async function main(){
  const {values:v,positionals:[command]}=parseArgs({allowPositionals:true,options:{
    study:{type:'string'},out:{type:'string'},review:{type:'string'},approve:{type:'string'},antigravity:{type:'boolean'}
  }});
  const study=v.study?validateStudy(read(v.study)):example;
  if(command==='review'){
    if(v.study&&v.antigravity)throw Error('Custom studies require the Gemini API.');
    return save(v.out,await review(study,{local:v.antigravity}));
  }
  if(command==='original')return save(v.out,await original(study));
  if(command==='verify'){
    const saved=read(v.review||new URL('./replay.json',import.meta.url));
    const {report}=verifyRecord(saved,v.study?study:undefined);
    console.log('Recorded comparison and fingerprints match.',report.verdict,report.delta);
    return;
  }
  if(command!=='run'||!v.review)throw Error('Use review, original, run --review FILE [--approve INDEX], or verify.');
  const r=read(v.review);
  if(r.studyHash!==hash(study)||r.inputHash!==hash(makeInput(study)))throw Error('Study differs from the reviewed input.');
  if(v.approve===undefined)return save(v.out,assess(study,r));
  const index=Number(v.approve);
  if(!Number.isSafeInteger(index)||!assess(study,r).eligible[index])throw Error('Unsupported edit. Needs human review.');
  const base=await original(study);
  const report=base.verdict?base:await applyApproved(study,r.flags[index],base);
  if(v.out)console.log(report.verdict,report.original?.value,report.patched?.value,report.delta,report.reason);
  save(v.out,{review:r,index,report});
  if(!Number.isFinite(report.delta))process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
