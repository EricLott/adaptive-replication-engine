"""Reconcile a saved discovery run. Default mode is offline and needs only Python."""
import argparse
import csv
import json
from pathlib import Path
import re
import tempfile

from corpus import digest, read
from screen import HERE, SCRIPTS, annotate, export, extract, locked
from report import validate

def require(ok, message):
    if not ok:
        raise ValueError(message)

def history(root, item):
    paper = item["paper"]
    t = item["trace"]
    pmc = paper["pmcid"]
    for name in ("study", "run", "replay"):
        if name in t:
            require(re.fullmatch("[0-9a-f]{16}", t[name]), "Invalid record ID")
    folder = root/"library"/"studies"/t["study"]
    files = folder/"files"
    require((root/"xml"/(pmc+".xml")).is_file(), "Missing local source for "+pmc)
    paras,_ = extract(root, paper)
    require(read(files/"paragraphs.json")==paras, "Paragraphs changed for "+pmc)
    require(read(files/"source.json")=={k:paper[k] for k in ("doi","pmcid","url","sha256")}, "Article identity changed for "+pmc)
    for name in SCRIPTS:
        require((files/name).read_bytes()==(HERE/name).read_bytes(), "Guest script changed for "+pmc)
    count = sum(h["status"] in ("flip","mismatch") for h in item["hits"])
    require(not any(h["status"]=="flip" for h in item["hits"]) or "replay" in t, "Missing replay for "+pmc)
    for key in ("run", "replay"):
        if key not in t:
            continue
        record = read(folder/"runs"/(t[key]+".json"))
        for field,identity in [("studyId","study"),("id",key),("snapshot","snapshot"),("inputHash","recipe"),("engineVersion","version")]:
            require(record[field]==t[identity], "Run identity changed for "+pmc)
        output = record["execution"]
        require(not output["exitCode"] and not output["limited"] and not output.get("error"), "Execution failure for "+pmc)
        require(digest(output["stdout"].encode())==t["output_sha256"], "Guest output changed for "+pmc)
        require(annotate(paras,json.loads(output["stdout"].strip().splitlines()[-1]))==item["hits"], "Check changed for "+pmc)
        if item["hits"]:
            require(record["values"]["candidate_count"]==count, "Signal count changed for "+pmc)
        else:
            require(record["status"]=="review", "Invalid empty screen for "+pmc)

def audit(root, full=False, cli=None):
    data,_,_,run = validate(root)
    papers = locked(root)
    require(len(papers)>0 and not run["blocked"] and not any(r.get("error") for r in data), "Incomplete run")
    extra = ()
    if "workers" in run:
        from parallel_screen import EXTRA
        extra = EXTRA
    modules = {name:digest((HERE/name).read_bytes()) for name in (*SCRIPTS,"screen.py","corpus.py","discover.py",*extra)}
    require(modules==run["modules"], "Screening code changed")
    sig = digest(json.dumps({"cohort":run["cohort_sha256"],"cli":run["cli_sha256"],"files":modules},sort_keys=True).encode())
    require(sig==run["signature"], "Run fingerprint changed")
    if cli:
        require(digest(cli.read_bytes())==run["cli_sha256"], "Executable changed")
    if (root/"independent.json").exists():
        ref=read(root/"independent.json")
        require(ref["source_sha256"]==run["results_sha256"], "Independent results are for another run")
        pairs=[(r["paper"]["pmcid"],i,h) for r in data for i,h in enumerate(r["hits"]) if h["kind"] in ("F","t","z","r","chi2")]
        require(len(pairs)==len(ref["reference_checks"]), "Incomplete independent check")
        for (pmc,i,h),x in zip(pairs,ref["reference_checks"]):
            require((pmc,i,h["expression"],h["computed"])==(x["pmcid"],x["index_in_hits"],x["expression"],x["cli_p"]), "Reference input changed for "+pmc)
            if h["computed"] is not None:
                require(abs(h["computed"]-x["scipy_p"])<=1e-10, "Independent value differs for "+pmc)
    with tempfile.TemporaryDirectory() as tmp:
        export(Path(tmp),data,"checks")
        with (Path(tmp)/"checks.csv").open(encoding="utf-8-sig",newline="") as a, (root/"checks.csv").open(encoding="utf-8-sig",newline="") as b:
            require(list(csv.reader(a))==list(csv.reader(b)), "CSV and results differ")
    if full:
        for item in data:
            history(root,item)
        print("Local XML, guest inputs and raw CLI outputs verified for",len(papers),"papers and",sum("replay" in r["trace"] for r in data),"replays.")
    print("Verified run",run["signature"])

if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path)
    parser.add_argument("--full",action="store_true",help="Also require the local XML files and original CLI library.")
    parser.add_argument("--cli",type=Path,help="Also compare the exact executable digest.")
    args=parser.parse_args()
    audit(args.root,args.full,args.cli)
