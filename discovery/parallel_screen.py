"""Run independent Adaptive workers against disjoint parts of a locked cohort."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse
from collections import Counter
import json
import time
import tempfile

from discover import service,run_one
from screen import locked, extract, export, HERE, SCRIPTS
from corpus import digest, write, read, now

EXTRA=("parallel_screen.py","expand.py","frame.py")
def run(root, binary, workers):
    start=time.monotonic()
    papers=locked(root)
    batch=root/"screens"
    batch.mkdir(exist_ok=True)
    if len({r["pmcid"] for r in papers})!=len(papers):
        raise ValueError("Duplicate identifiers")
    modules={k:digest((HERE/k).read_bytes()) for k in (*SCRIPTS,"screen.py","corpus.py","discover.py",*EXTRA)}
    manifest={"cohort":digest((root/"cohort.json").read_bytes()),"cli":digest(binary.read_bytes()),"files":modules}
    signature=digest(json.dumps(manifest,sort_keys=True).encode())
    started=now()
    print(started,signature,flush=True)
    def process(index):
        rows=[]
        with service(binary,root/"library") as (api,engine), tempfile.TemporaryDirectory(dir=root) as folder:
            for pos in range(index,len(papers),workers):
                paper=papers[pos]
                path=batch/(paper["pmcid"]+".json")
                row=read(path) if path.exists() else {}
                if row.get("signature")!=signature or row.get("error") or row.get("paper")!=paper:
                    row={"paper":paper,"signature":signature,"time":now(),"hits":[],"model":{"stage":"off"}}
                    t=time.monotonic()
                    try:
                        paras,abstract=extract(root,paper)
                        row["trace"],row["hits"]=run_one(api,Path(folder),paper,paras,abstract,True)
                    except (RuntimeError,ValueError) as exc:
                        row["error"]=str(exc)
                        print("Blocked",paper["pmcid"],row["error"][:140],flush=True)
                    row["seconds"]=round(time.monotonic()-t,4)
                    write(path,row)
                rows.append((pos,row))
                if len(rows)==3 and all(x.get("error") for _,x in rows):
                    raise ValueError("Three consecutive blocks. Inspect the worker.")
                if index==0 and (len(rows)%10==0 or len(rows)==1):
                    print("Worker 1",len(rows),"of",len(papers[::workers]),"after",round(time.monotonic()-start,1),"seconds",flush=True)
        return engine,rows
    with ThreadPoolExecutor(max_workers=workers) as pool:
        chunks=list(pool.map(process,range(workers)))
    versions={v for v,_ in chunks}
    if len(versions)!=1:
        raise ValueError("Engine versions differ")
    result=[r for _,r in sorted(x for _,chunk in chunks for x in chunk)]
    if [r["paper"] for r in result]!=papers:
        raise ValueError("Order or sample changed")
    write(root/"results.json",result)
    export(root,result,"checks")
    info={"signature":signature,"modules":modules,"engine":versions.pop(),"workers":workers,
          "cohort_sha256":manifest["cohort"],"cli_sha256":manifest["cli"],"started":started,
          "completed":now(),"results_sha256":digest((root/"results.json").read_bytes()),
          "blocked":sum(bool(x.get("error")) for x in result),"model_calls":0}
    write(root/"run.json",info)
    print("Completed. Blocked",info["blocked"],"elapsed",round(time.monotonic()-start,1))
    if info["blocked"]:
        raise SystemExit("Inspect blocked screens before use.")

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root",type=Path)
    ap.add_argument("--cli",required=True,type=Path)
    ap.add_argument("--workers",type=int,choices=range(1,9),default=5)
    a=ap.parse_args()
    run(a.root.resolve(),a.cli.resolve(),a.workers)
