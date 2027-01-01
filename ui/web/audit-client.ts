import info from "../../web/study.json";
import saved from "../../web/recording.json";
import { coversClaim } from "../../web/check-scope.mjs";
import { runStaticStudy } from "../../web/replication/static.mjs";

declare const __ARE_STATIC__: boolean;

export type Study = {
  title:string; doi:string; year:number; source:string; code:string; data:string;
  gemini:boolean; local:boolean; staticMode:boolean; hash:string; rows:number; recorded:boolean;
  antigravity?:boolean;
};
export type Proposal = {
  supported:boolean; claim:string; codeQuote:string; issue:string; plan:string; alternative:string;
  model:string; usage:Record<string,number>; checkAvailable:boolean;
  promptHash?:string; inputHash?:string; recordedAt?:string; provider?:string; requestId?:string;
  readAt?:string; sourceHash?:string; codeHash?:string;
};
export type Result = {
  attempts:number; accuracy:number; baseline:number; brier:number; correct:number; makes:number;
  detected:number; missed:number; playerAccuracy:number; run:string; replay:string; hash:string;
  report:string; method:string; archivedRun?:string; archivedReplay?:string; receiptHash?:string;
};

async function request<T>(path:string, payload?:Record<string,unknown>, cancel?:AbortSignal):Promise<T> {
  const deadline = AbortSignal.timeout(payload?.provider === "antigravity" ? 210000 : 100000);
  const response = await fetch("/api/audit" + path, {
    method:payload ? "POST":"GET", credentials:"omit", cache:"no-store", redirect:"error",
    ...(payload && {headers:{"Content-Type":"application/json","X-Adaptive":"review"},body:JSON.stringify(payload)}),
    signal:cancel ? AbortSignal.any([cancel,deadline]) : deadline,
  });
  const body=await response.json();
  if(!response.ok) throw Error(body.error || "Request failed. Please try again.");
  return body;
}
const recording:Proposal = {...saved,checkAvailable:saved.anchored && coversClaim(saved.claim)};
export async function getStudy():Promise<Study>{
  const runtime=__ARE_STATIC__ ? {gemini:false, local:false, hash:info.hash} :
    await request<{gemini:boolean;local:boolean;hash:string;antigravity?:boolean}>("");
  if(runtime.hash!==info.hash) throw Error("This study changed. Refresh the page.");
  return {...info,...runtime, staticMode:__ARE_STATIC__,recorded:!!recording.recordedAt &&
    recording.sourceHash===info.hash && recording.codeHash===info.codeHash};
}
export async function readStudy(study:Study, key?:string, viaCli=false, cancel?:AbortSignal):Promise<Proposal>{
  if (viaCli) {
    if (__ARE_STATIC__ || !study.local || !study.antigravity || key) throw Error("Antigravity requires the local lab.");
    return request<Proposal>("/read",{hash:study.hash,provider:"antigravity"},cancel);
  }
  if (!key && !study.gemini && study.recorded) return structuredClone(recording);
  if (__ARE_STATIC__ || (key && !study.local)) throw Error("The live reader requires an Adaptive server.");
  return request<Proposal>("/read",{hash:study.hash,...(key && {key})},cancel);
}
export async function verifyStudy(study:Study, proposal:Proposal|null):Promise<Result>{
  // Model data cannot set a command, metric, path, or result. The reviewer can
  // explicitly switch to a manual check for unrelated findings.
  if(proposal && !(proposal.supported && proposal.checkAvailable))
    throw Error("Choose a manual check to verify this paper separately.");
  if (__ARE_STATIC__) return runStaticStudy();
  return request<Result>("/run",{hash:study.hash,approved:true});
}
