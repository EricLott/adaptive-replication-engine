import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assess,example,liveExample,validateStudy} from './policy.mjs';
import {verifyRecord,rerunRecord} from './cli.mjs';
import {review,apiReady,apiPayload,makeInput,reserve} from './reviewer.mjs';
import {original,applyApproved} from './engine.mjs';

const assets=new Map([['/','index.html'],['/app.js','app.js'],['/style.css','style.css']]);
const mime={html:'text/html',js:'text/javascript',css:'text/css'};
const file=new URL('./replay.json',import.meta.url);
const replay=existsSync(file)?verifyRecord(JSON.parse(readFileSync(file))):null;
const stop=(status,message)=>{throw Object.assign(Error(message),{status});};
const quota='Review limit reached. Use the recorded replay or try again later.';
async function body(req){
  if(req.headers['x-adaptive']!=='review'||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')||
      (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))stop(403,'Open the review from this site.');
  let n=0;
  const chunks=[];
  for await(const part of req){n+=part.length;if(n>200000)stop(413,'Upload exceeds 200 KB. Use smaller excerpts.');chunks.push(part);}
  let data;
  try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{stop(400,'Invalid JSON.');}
  if(!data||typeof data!=='object'||Array.isArray(data))stop(400,'Expected a JSON object.');
  return data;
}
export function createApp({local=false,fast=false,quotaDir=process.env.ADAPTIVE_QUOTA_DIR||resolve('.build/quota')}={}){
  const provider=local?'Antigravity CLI':apiReady()?'Gemini API':null;
  const max=Number(process.env.ADAPTIVE_DAILY_REVIEWS??30);
  if(!Number.isInteger(max)||max<0||max>100)throw Error('Set a daily limit between 0 and 100.');
  const sessions=new Map(),recordings=new Map(),liveRequests=[];
  let pending=0,running=0;
  const expire=()=>{
    for(const pool of [sessions,recordings])for(const [id,s] of pool)if(Date.now()>s.until)pool.delete(id);
  };
  const cleanup=setInterval(expire,60000).unref();
  async function handle(req){
    const path=req.url;
    if(req.method==='GET'&&path==='/api/status')return {provider,replay:!!replay,example:liveExample,
      replayStudy:replay?example:null,replayProvider:replay?.review.provider};
    if(req.method!=='POST'||!['/api/review','/api/original','/api/patch','/api/rerun','/api/reject'].includes(path))stop(404,'Unknown route.');
    const data=await body(req);
    expire();
    if(path==='/api/review'){
      const {mode}=data;
      if(!['live','replay'].includes(mode))stop(400,'Choose live or replay.');
      if(data.study!==undefined&&(mode!=='live'||provider!=='Gemini API'))stop(400,'Uploads require the live Gemini API.');
      const study=data.study===undefined?(mode==='replay'?example:liveExample):validateStudy(data.study);
      let reading;
      if(mode==='replay'){
        if(!replay)stop(404,'No verified recording is available.');
        if(recordings.size>=512)recordings.delete(recordings.keys().next().value);
        reading=replay.review;
      }else{
        if(!provider)stop(503,'Live review is unavailable. Use the recorded replay.');
        if(sessions.size+pending>=128)stop(429,'The lab is busy. Try again in a few minutes.');
        if(!local)apiPayload(makeInput(study));
        while(liveRequests.length&&Date.now()-liveRequests[0]>60000)liveRequests.shift();
        if(pending>=2||liveRequests.length>=4)stop(429,quota);
        reserve(quotaDir,max);
        pending++;liveRequests.push(Date.now());
        try{reading=assess(study,await review(study,{local,fast}));}
        catch(e){
          if(e.status===413)throw e;
          if(e.status===429)stop(429,quota);
          stop(502,'The provider did not return a valid review. No execution took place. Try the replay.');
        }finally{pending--;}
      }
      const id=randomUUID();
      const result={...reading,id,mode};
      if(mode==='replay'){
        result.eligible=reading.eligible.map((ok,i)=>ok&&i===replay.index);
        result.reasons=reading.reasons.map((reason,i)=>result.eligible[i]?'':reason||'No saved run for this proposal.');
      }
      (mode==='replay'?recordings:sessions).set(id,{study,result,until:Date.now()+15*60000});
      return result;
    }
    const {id,index}=data, s=sessions.get(id)??recordings.get(id);
    if(!s)stop(404,'Review expired. Begin a new review.');
    if(path==='/api/reject'){sessions.delete(id);recordings.delete(id);return {closed:true};}
    const saved=s.result.mode==='replay';
    const clean=!saved&&s.result.flags.length===0&&index===null;
    if(clean&&path==='/api/patch')stop(400,'No edit was proposed.');
    if(!clean&&(!Number.isInteger(index)||!s.result.eligible[index]))stop(400,'This edit needs human review.');
    if(s.busy||(!saved&&running>=2))stop(429,'An execution is already in progress. Retry shortly.');
    s.busy=true;running++;
    try{
      if(path==='/api/original'){
        if(s.base&&index!==s.index)stop(409,'Start a new review for a different patch.');
        s.index=index;
        s.base??=saved?replay.base:await original(s.study);
        return {id,...s.base};
      }
      if(path==='/api/rerun'){
        // Never run a script from a user's JSON. This route accepts only the
        // existing session reference for an already approved, completed run.
        if(saved||!s.base||s.base.verdict||s.index!==index||(!clean&&!Number.isFinite(s.report?.delta)))
          stop(409,'Finish this live calculation before checking a download.');
        if(s.rechecked)stop(409,'This session already ran its independent check. Use the CLI for further checks.');
        s.rechecked=true;
        const {id:session,...reading}=s.result;
        try{
          await rerunRecord({study:s.study,review:reading,index,baseline:s.base,report:s.report??null},s.study);
        }catch{stop(409,'The fresh R run could not confirm these outputs. Inspect the logs and rerun with the CLI.');}
        return {matched:true,calculations:clean?1:2};
      }
      if(!s.base||s.base.verdict||s.index!==index)stop(409,'The same proposal needs a matching original run first.');
      s.report??=saved?replay.report:await applyApproved(s.study,s.result.flags[index],s.base);
      return {id,...s.report};
    }finally{s.busy=false;running--;}
  }
  const server=createServer({requestTimeout:20000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if(local&&!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host||'')){res.writeHead(403);res.end();return;}
    if(req.method==='GET'&&assets.has(req.url)){
      const name=assets.get(req.url);
      res.setHeader('content-type',mime[name.split('.')[1]]+'; charset=utf-8');
      res.end(readFileSync(new URL('./public/'+name,import.meta.url)));return;
    }
    res.setHeader('content-type','application/json; charset=utf-8');
    try{res.end(JSON.stringify(await handle(req)));}
    catch(e){
      res.statusCode=e.status||500;
      if(e.status===429)res.setHeader('Retry-After','60');
      res.end(JSON.stringify({error:e.status?e.message:'The server could not complete the request.'}));
    }
  });
  server.on('close',()=>clearInterval(cleanup));
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const local=process.argv.includes('--antigravity'), port=Number(process.env.PORT||4386);
  const server=createApp({local,fast:process.argv.includes('--fast')});
  server.listen(port,'127.0.0.1',()=>console.log('Adaptive listening on http://127.0.0.1:'+port));
}
