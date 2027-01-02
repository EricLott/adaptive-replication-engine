// One clean Chrome context per case. Write first responses before acting on them.
import {chromium} from '../../ui/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {cases,freeze,approved,grade,summarize} from './score.mjs';
import {apiProtocolHash,hash} from '../reviewer.mjs';
import {liveExample,validateStudy} from '../policy.mjs';
import {verifyRecord} from '../cli.mjs';

const url=new URL(process.env.ADAPTIVE_URL);
if(url.protocol!=='https:'||!process.argv.includes('--live'))throw Error('Set ADAPTIVE_URL and select --live explicitly.');
assert.equal(apiProtocolHash,freeze.apiProtocolHash);
const status=await (await fetch(new URL('/api/status',url))).json();
assert.equal(status.provider,'Gemini API');
assert.equal(hash(status.example),hash(liveExample));
for(const item of cases)validateStudy(item.study);
const out='.build/holdout-'+Date.now();
await mkdir(out,{recursive:true});
console.log('First attempts in',out);
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
const rows=[],starts=[];
const save=()=>writeFile(out+'/results.json',JSON.stringify(rows,null,2)+'\n');
async function exercise(page,item,row){
  const {study}=item;
  page.setDefaultTimeout(10000);
  const button=name=>page.getByRole('button',{name});
  const step=async (name,route)=>{
    const [response]=await Promise.all([page.waitForResponse(r=>r.url()===new URL('/api/'+route,url).href,{timeout:90000}),button(name).click()]);
    if(!response.ok())throw Error(route+' HTTP '+response.status());
    const {id,...data}=await response.json();
    return data;
  };
  await page.goto(url.href,{timeout:30000});
  await button(/Upload your own study/).click();
  for(const [field,name,type] of [['paper','paper.txt','text/plain'],['code',study.file,'text/plain'],['csv','data.csv','text/csv']]){
    await page.locator('input[name='+field+']').setInputFiles({name,mimeType:type,buffer:Buffer.from(study[field])});
  }
  for(const field of ['metric','expected','tolerance','material'])
    await page.locator('input[name='+field+']').fill(String(study[field]));
  if(starts.length>=4)await wait(Math.max(0,64000-(Date.now()-starts.at(-4))));
  starts.push(Date.now());
  row.startedAt=new Date().toISOString();
  const r=row.review=await step(/Review with Gemini/,'review');
  await save();
  const outcome=grade(item,r);
  await page.screenshot({path:out+'/'+item.id+'-proposal.png',fullPage:true});
  if(r.flags.length&&!r.eligible[0]){row.blocked=true;return;}
  const baseline=await step(/Run original/,'original');
  row.original=baseline.original.value;
  if(!baseline.verdict&&r.flags.length){
    if(!approved(item,r)){row.withheld=true;return;}
    await step(/Approve patch and run/,'patch');
  }
  const [download]=await Promise.all([page.waitForEvent('download'),button(/Download evidence/).click()]);
  const file=out+'/'+item.id+'.json';
  await download.saveAs(file);
  const record=row.evidence=JSON.parse(await readFile(file,'utf8'));
  assert.deepEqual(record.review,r);
  verifyRecord(record,validateStudy(study));
  row.walkthroughMs=Date.now()-starts.at(-1);
  await save();
  await button(/Recheck evidence locally/).click();
  await page.getByText(/SHA-256 hashes match/).waitFor();
  if(!baseline.verdict){
    await page.getByText('Verify a download in R',{exact:true}).click();
    await page.getByLabel('Evidence file').setInputFiles(file);
    const result=await step(/Run again in R/,'rerun');
    assert.equal(result.matched,true);
    await page.getByText(/Fresh R execution.*matched/i).waitFor();
    row.rechecked=true;
  }
  console.log(item.id,outcome,row.original,record.report?.patched?.value,r.ms,row.rechecked);
  await page.screenshot({path:out+'/'+item.id+'-evidence.png',fullPage:true});
}
try{
  for(const item of cases){
    const page=await browser.newPage({viewport:{width:1366,height:875}});
    const row={id:item.id};
    rows.push(row);
    try{await exercise(page,item,row);}
    catch(e){
      row.error=e.message.split('\n')[0].slice(0,120);
      console.log(item.id,row.error);
      await page.screenshot({path:out+'/'+item.id+'-failure.png',fullPage:true}).catch(()=>{});
      if(!row.startedAt)throw e;
    }finally{
      await save();
      await page.close();
    }
  }
  console.log(summarize(rows));
}finally{await browser.close();}
