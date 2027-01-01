// Optional, local, one-shot blind reading through the installed Antigravity CLI.
// Neither the verifier nor its outputs are imported. Never used by the HTTP server.
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp,rmdir,writeFile,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {reviewProtocol} from "./blind.mjs";
import {loadSource,study} from "./source.mjs";

const digest = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const model="gemini-helium-high";
const protocol=reviewProtocol();
const pins=await loadSource();
const input=[
  {type:"text",text:"Article\n"+pins.paper},
  {type:"text",text:"Analysis program\n"+pins.code},
  {type:"text",text:"Dataset structure\n"+JSON.stringify({columns:pins.columns,rows:pins.rows})},
];
const prompt=[protocol.system_instruction,
  "Use only this message. Do not use tools, files, prior conversations or external resources.",
  ...input.map(i=>i.text)].join("\n\n");
const schema=protocol.response_format.schema;
const settings={toolPermission:"strict",allowNonWorkspaceAccess:false,permissions:{deny:[
  "read_file(*)","write_file(*)","read_url(*)","execute_url(*)","command(*)","mcp(*)"]}};
const args=["--mode","plan","--disable-slash-commands","--sandbox","--no-server","--print-timeout","165s",
  "--model",model,"--settings",JSON.stringify(settings),"--input-format","stream-json","--output-format","stream-json",
  "--json-schema",JSON.stringify(schema)];
const env=Object.fromEntries(["HOME","USER","USERPROFILE","USERNAME","APPDATA","LOCALAPPDATA","PATH","PATHEXT",
  "SystemRoot","SystemDrive","ProgramData","ProgramFiles","ComSpec","TEMP","TMP","TMPDIR","LANG","LC_ALL","TZ",
  "XDG_CONFIG_HOME","XDG_CACHE_HOME","XDG_DATA_HOME","XDG_RUNTIME_DIR","DBUS_SESSION_BUS_ADDRESS"]
  .filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
const cwd=await mkdtemp(join(tmpdir(),"are-review-"));
const output=resolve(process.argv[2] || ".build/blind-capture.json");
await mkdir(resolve(output,".."),{recursive:true});
try {
  const child=spawn(process.platform==="win32"?"agy.exe":"agy",args,
    {env,cwd,windowsHide:true,timeout:180000,stdio:["pipe","pipe","pipe"]});
  let stdout="",failed=false;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data",s=>{if(stdout.length+s.length>2_097_152){failed=true;child.kill();}else stdout+=s;});
  child.stderr.resume();
  child.stdin.on("error",()=>{failed=true;});
  const closed=new Promise((ok,err)=>child.once("close",ok).once("error",err));
  child.stdin.end(JSON.stringify({event:"user",message:{content:prompt.replaceAll("@","\\u0040")}})+"\n");
  const exit=await closed;
  const events=stdout.split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s));
  const final=events.filter(m=>m.event==="result");
  if(exit!==0||failed||final.length!==1||final[0].result?.status!=="SUCCESS"||
      events.some(m=>m.init?.permission_mode==="always-proceed"||/tool/.test(m.event))){
    console.error("Exit",exit,"Events",Array.from(new Set(events.map(m=>m.event))),"Status",final[0]?.result?.status);
    throw Error("Restricted review did not complete successfully.");
  }
  const response=final[0].result.structured_output;
  if(typeof response?.supported!=="boolean"||Object.keys(response).length!==6||
     Object.keys(schema.properties).some(k=>k!=="supported"&&typeof response[k]!=="string"))throw Error("Invalid review shape");
  const anchored=response.supported&&response.claim.trim().length>=12&&response.codeQuote.trim().length>=5&&
    pins.paper.includes(response.claim.trim())&&pins.code.includes(response.codeQuote.trim());
  const record={...response,provider:"Antigravity CLI",model,recordedAt:new Date().toISOString(),usage:{},
    promptHash:digest(protocol),inputHash:digest(input),messageHash:digest(prompt),sourceHash:study.hash,
    codeHash:study.codeHash,anchored};
  for(const field of ["input_tokens","output_tokens"]){
    const n=final[0].result[field];
    if(Number.isSafeInteger(n)&&n>=0)record.usage[field]=n;
  }
  await writeFile(output,JSON.stringify(record,null,2)+"\n",{flag:"wx"});
  console.log(JSON.stringify(record,null,2));
}finally{await rmdir(cwd).catch(()=>{});}
