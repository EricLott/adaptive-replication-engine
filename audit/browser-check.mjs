// Optional clean-browser smoke test. A live reading must be selected explicitly.
import {chromium} from '../ui/node_modules/playwright/index.mjs';
import {mkdir} from 'node:fs/promises';
import {readFile,writeFile} from 'node:fs/promises';
import {verifyRecord} from './cli.mjs';
import {score} from './bench.mjs';
import {labels} from './bench-cases.mjs';
import {liveExample} from './policy.mjs';
import {hash,makeInput,apiProtocolHash} from './reviewer.mjs';
import assert from 'node:assert/strict';
const live=process.argv.includes('--live');
const url=process.env.ADAPTIVE_URL||'http://127.0.0.1:4386/';
const out='.build/browser-'+Date.now();
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
try{
  const page=await browser.newPage({viewport:{width:1366,height:875}});
  const requests=[];
  page.on('request',r=>requests.push(r));
  page.on('pageerror',e=>console.error(e.message));
  const click=name=>page.getByRole('button',{name}).click({timeout:15000});
  const shot=async step=>{await page.screenshot({path:out+'/'+step+'.png',fullPage:true});};
  const checkDownload=async()=>{
    const [download]=await Promise.all([page.waitForEvent('download'),click(/download evidence/i)]);
    await download.saveAs(out+'/evidence.json');
    const {base,report}=verifyRecord(JSON.parse(await readFile(out+'/evidence.json','utf8')));
    return report??base;
  };
  const step=async (name,path)=>{
    const reply=page.waitForResponse(r=>r.url().endsWith('/api/'+path),{timeout:190000});
    await click(name);
    const response=await reply;
    assert.equal(response.status(),200);
    const data=await response.json();
    console.log(path,data.mode||'',data.model||'',data.ms||'',data.verdict||'',data.delta??'');
    return data;
  };
  await page.goto(url);
  await page.getByRole('button',{name:/recorded replay/i}).waitFor();
  await shot('study');
  if(await page.locator('html[data-replay]').count()){
    assert.ok(!live,'A static page cannot supply a live run.');
    await click(/recorded replay/i);
    await click(/View original record/i);
    await click(/View saved comparison/i);
    await click(/Recheck evidence locally/i);
    await page.getByText(/SHA-256 hashes match/i).waitFor();
    await shot('evidence');
    const report=await checkDownload();
    assert.ok(requests.every(r=>r.method()==='GET'&&!r.url().includes('/api/')));
    console.log('Static record verified',report.verdict,report.delta,out);
  }else{
  const start=Date.now();
  const r=await step(live?/Review with Gemini/i:/recorded replay/i,'review');
  assert.equal(r.mode,live?'live':'replay');
  await page.waitForSelector('.mode');
  await shot('review');
  if(live){
    const {id,...review}=r;
    await writeFile(out+'/review.json',JSON.stringify(review,null,2)+'\n');
    console.log('First review saved to',out);
    assert.equal(r.inputHash,hash(makeInput(liveExample)));
    if(r.provider==='Gemini API')assert.equal(r.protocolHash,apiProtocolHash);
    if(r.flags.length&&(!r.eligible[0]||score(liveExample,labels[0],[r.flags[0]]).outcome!=='hit'))
      throw Error('First response differs from the pre-reviewed edit. Inspect the saved response before approving.');
  }
  const original=await step(live?/Run original/i:/View original record/i,'original');
  assert.equal(original.verdict,null);
  let report=original;
  if(r.flags.length){
    await page.getByRole('button',{name:/Approve patch|View saved comparison/}).waitFor();
    await shot('original');
    report=await step(live?/Approve patch/i:/View saved comparison/i,'patch');
    assert.equal(report.delta,report.patched.value-report.original.value);
    assert.equal(report.hashes.environment,report.hashes.patchedEnvironment);
  }else{
    await page.getByRole('heading',{name:'Original reproduced'}).waitFor();
    assert.equal(await page.getByRole('button',{name:/Approve patch/}).count(),0);
  }
  await click(/Recheck evidence locally/i);
  await page.getByText(/SHA-256 hashes match/i).waitFor();
  const duration=Date.now()-start;
  await shot('evidence');
  assert.equal((await checkDownload()).delta,report.delta);
  if(live){
    await page.getByText('Verify a download in R',{exact:true}).click();
    const upload=page.getByLabel('Evidence file');
    await upload.setInputFiles({name:'mismatch.json',mimeType:'application/json',buffer:Buffer.from('{}')});
    await click(/Run again in R/);
    await page.getByText(/file differs from the current record/).waitFor();
    assert.equal(requests.filter(x=>x.url().endsWith('/api/rerun')).length,0);
    await upload.setInputFiles(out+'/evidence.json');
    assert.equal((await step(/Run again in R/,'rerun')).matched,true);
    await page.getByText(/Fresh R execution.*matched/i).waitFor();
    await shot('rerun');
  }
  console.log('Walkthrough ms',duration,'Screens in',out);
  }
}finally{await browser.close();}
