"""Run the local Adaptive discovery pipeline over a fixed public cohort."""
from pathlib import Path
from contextlib import contextmanager
from collections import Counter
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

from corpus import acquire, digest, write, read, now
from screen import HERE, SCRIPTS, locked, extract, annotate, export, preview


@contextmanager
def service(binary, home):
    """A separate library and no inherited model credentials."""
    env = {k:os.environ[k] for k in ("WINDIR","SystemRoot","TEMP","TMP","TMPDIR","LANG") if k in os.environ}
    env["ARE_HOME"] = str(home.resolve())
    with subprocess.Popen([str(binary.resolve()),"serve"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          text=True,encoding="utf-8",env=env,bufsize=1) as child:
        def request(command, **data):
            child.stdin.write(json.dumps({"command":command,**data})+"\n")
            child.stdin.flush()
            line=child.stdout.readline()
            if not line:
                raise RuntimeError("CLI worker stopped")
            reply=json.loads(line)
            if not reply.get("ok"):
                raise RuntimeError(str(reply.get("error","CLI error"))[:300])
            return reply["data"]
        try:
            status=request("doctor")
            if not status["python"] or not status["readOnlyGuest"] or status["networkInGuest"] or Path(status["home"]).resolve()!=home.resolve():
                raise RuntimeError("Isolated CLI runtime unavailable")
            yield request,status["engine"]
        finally:
            child.stdin.close()
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                child.kill()


def proposal(paper,paras,abstract,cache,budget):
    """Strictly opt-in, and never passed to the guest or to the comparison policy."""
    from gemini_reader import propose, ProposalError
    if cache.exists():
        return read(cache)
    if budget["remaining"]<=0:
        return {"stage":"budget_exhausted"}
    chosen={"abstract":abstract[:3500]} if abstract else {}
    for p in sorted(paras,key=lambda p: (not bool(re.search(r"[Ft]\s*\(|[pP]\s*[<>=]",p["text"])),p["section"])):
        if len(chosen)>=60:
            break
        if len(p["text"]) + sum(map(len,chosen.values()))<=58000:
            chosen[p["id"]]=p["text"]
    budget["remaining"]-=1
    try:
        answer=propose(paper["title"][:350], chosen)
        result={"stage":"proposed" if answer["supported"] else "abstained","annotation":answer}
    except ProposalError as e:
        result={"stage":"failed","reason":str(e)[:100]}
    write(cache,result)
    return result


def run_one(api,base,paper,paras,abstract,replay):
    source=base/"source.txt"
    scripts=base/"inputs"
    scripts.mkdir(exist_ok=True)
    for name in SCRIPTS:
        shutil.copyfile(HERE/name,scripts/name)
    write(scripts/"paragraphs.json",paras)
    write(scripts/"source.json",{k:paper[k] for k in ("doi","pmcid","url","sha256")})
    source.write_text("\n".join([paper["title"],paper["doi"],abstract]+
                      [p["id"]+" | "+p["section"]+" | "+p["text"] for p in paras]),encoding="utf-8")
    study=api("import",paper=str(source),folder=str(scripts),entry="check.py",
              title="Numerical screen "+paper["pmcid"],claims=[{
                  "key":"candidate_count","expected":0,
                  "locator":"Screen policy only. Count inconsistent pairs. No paper-level verdict.",
                  "label":"Unresolved numerical signals (zero is a screening reference)"}])
    run=api("run",study=study["id"])
    def parse(run):
        exe=run["execution"]
        if exe["exitCode"] or exe.get("error") or exe.get("limited") or run["status"]=="blocked":
            raise RuntimeError(str(exe.get("error") or exe["stderr"] or run["summary"])[-380:])
        hits=annotate(paras,json.loads(exe["stdout"].strip().split("\n")[-1]))
        signals=sum(h["status"] in ("flip","mismatch") for h in hits)
        if hits and (run["values"].get("candidate_count")!=signals or run["status"]!=("different" if signals else "matched")):
            raise RuntimeError("Output and screening count disagree")
        if not hits and run["status"]!="review":
            raise RuntimeError("A missing check cannot pass")
        return hits
    hits=parse(run)
    trace={"study":study["id"],"run":run["id"],"snapshot":run["snapshot"],"recipe":run["inputHash"],
           "output_sha256":digest(run["execution"]["stdout"].encode()),"version":run["engineVersion"]}
    if replay and any(r["status"]=="flip" for r in hits):
        again=api("replay",study=study["id"],run=run["id"])
        if again["inputHash"]!=run["inputHash"] or parse(again)!=hits:
            raise RuntimeError("Replayed screen changed")
        trace["replay"]=again["id"]
    return trace,hits


def screen(root,binfile,limit,model_calls):
    records=locked(root)
    batch=root/"screens"
    batch.mkdir(exist_ok=True)
    budget={"remaining":model_calls}
    identity={k:digest((HERE/k).read_bytes()) for k in (*SCRIPTS,"screen.py","corpus.py","discover.py")}
    signature=digest(json.dumps({"cohort":digest((root/"cohort.json").read_bytes()),
          "cli":digest(binfile.read_bytes()),"files":identity},sort_keys=True).encode())
    result=[]
    with service(binfile,root/"library") as (api,version),tempfile.TemporaryDirectory(dir=root) as folder:
        print("Engine",version,"fingerprint",signature,flush=True)
        for i,paper in enumerate(records[:limit],1):
            pmc=paper["pmcid"]
            start=time.perf_counter()
            paras,abstract=extract(root,paper)
            model=proposal(paper,paras,abstract,batch/(pmc+".proposal.json"),budget) if model_calls else {"stage":"off"}
            cached=batch/(pmc+".json")
            row=read(cached) if cached.exists() else {}
            if row.get("signature")!=signature or row.get("error") or row.get("paper")!=paper:
                row={"paper":paper,"signature":signature,"time":now(),"hits":[]}
                try:
                    row["trace"],row["hits"]=run_one(api,Path(folder),paper,paras,abstract,True)
                except (RuntimeError,ValueError) as e:
                    row["error"]=str(e)
                    print("BLOCKED",pmc,row["error"],flush=True)
                row["seconds"]=round(time.perf_counter()-start,4)
                write(cached,row)
            row["model"]=model
            result.append(row)
            if i%10==0 or i==1:
                print("Processed",i,"of",len(records[:limit]),"records",flush=True)
            if i==3 and all(x.get("error") for x in result):
                raise RuntimeError("Three blocked runs. Check the guest before continuing.")
    if len(result)==len(records):
        write(root/"results.json",result)
        export(root,result,"checks")
        write(root/"run.json",{"signature":signature,"modules":identity,"engine":version,
              "cohort_sha256":digest((root/"cohort.json").read_bytes()),"cli_sha256":digest(binfile.read_bytes()),
              "completed":now(),"results_sha256":digest((root/"results.json").read_bytes()),
              "blocked":sum(bool(x.get("error")) for x in result),"model_calls":model_calls-budget["remaining"]})
    return result


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=("acquire","preview","run","report","all"))
    parser.add_argument("root",type=Path)
    parser.add_argument("--cli",type=Path,help="Path to the installed are or are.exe")
    parser.add_argument("--count",type=int,default=100)
    parser.add_argument("--limit",type=int,help="Only process the first N records without finalizing the whole cohort")
    parser.add_argument("--gemini-calls",type=int,default=0,help="Send permitted public passages only. 0 disables Gemini.")
    opt=parser.parse_args()
    root=opt.root.resolve()
    if not 1<=opt.count<=500 or not 0<=opt.gemini_calls<=500 or (opt.limit is not None and opt.limit<1):
        parser.error("Invalid sample size, limit or request budget")
    if opt.gemini_calls and not os.environ.get("GEMINI_API_KEY"):
        parser.error("Missing GEMINI_API_KEY for requested paid/limited service")
    if opt.action=="acquire" or opt.action=="all" and not (root/"cohort.json").exists():
        acquire(root,opt.count)
    if opt.action=="preview":
        preview(root)
    if opt.action in ("run","all"):
        if not opt.cli or not opt.cli.is_file():
            parser.error("--cli is required")
        result=screen(root,opt.cli,opt.limit,opt.gemini_calls)
        if any(x.get("error") for x in result):
            raise SystemExit("One or more screens are blocked. See the evidence before retrying.")
    if opt.action=="report" or opt.action=="all" and opt.limit is None:
        from report import build
        build(root)


if __name__=="__main__":
    main()
