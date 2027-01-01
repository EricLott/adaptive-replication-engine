import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {verifyRecord} from './cli.mjs';
import {example} from './policy.mjs';

// Copy the contents of this directory into a static site's audit/ path.
// Refuse a stale, inconsistent or session-bound recording before writing files.
const root=new URL('./',import.meta.url);
const out=new URL('../.build/audit-site/',root);
const read=name=>readFileSync(new URL(name,root),'utf8');
const record=verifyRecord(JSON.parse(read('replay.json')),example);
const {review,index}=record;
review.mode='replay';
review.eligible=review.eligible.map((ok,i)=>ok && i===index);
review.reasons=review.reasons.map((reason,i)=>review.eligible[i]?'':reason||'No saved run for this proposal.');
const json=JSON.stringify({example,...record},(key,value)=>{
  if(key==='id')throw Error('The replay must not contain session IDs.');
  return value;
});
const html=read('public/index.html')
  .replace('<html lang="en">','<html lang="en" data-replay>')
  .replace('<title>Adaptive · Replication Lab</title>',
    `<title>Adaptive · Recorded replay · Venter et al.</title>
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">`)
  .replace('Opening the replication lab…','Opening the recorded replay…')
  .replace('R sandbox · Human approval required','Recorded replay · No live calls');
if(!html.includes(' data-replay>')||!html.includes('<title>Adaptive · Recorded replay'))
  throw Error('Check the static export markers in public/index.html.');
mkdirSync(out,{recursive:true});
for(const name of ['app.js','style.css'])copyFileSync(new URL('public/'+name,root),new URL(name,out));
writeFileSync(new URL('replay.json',out),json+'\n');
writeFileSync(new URL('index.html',out),html);
console.log('Verified and exported the recorded replay to .build/audit-site/');
