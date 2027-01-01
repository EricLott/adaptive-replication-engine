"""Screen a locked cohort, preserving the source link for each suggestion."""
from collections import Counter
from pathlib import Path
import argparse
import csv
import json
import re
import sys
import time
from corpus import digest, read, write, text, paragraphs, checked_xml, now
import check

HERE=Path(__file__).resolve().parent
SCRIPTS=("statchecks.py","effectchecks.py","check.py")
def locked(root):
    plan=read(root/"cohort.json")
    if digest((root/"search.json").read_bytes())!=plan["frame_hash"]:
        raise ValueError("Search manifest changed")
    records=plan["papers"]
    if len(set(r["doi"].lower() for r in records))!=len(records) or len(records)!=read(root/"search.json")["size"]:
        raise ValueError("Duplicate or incomplete cohort")
    return records

def extract(root,paper):
    article=checked_xml(root,paper)
    paras=paragraphs(article)
    if len(paras)!=paper["paragraphs"]:
        raise ValueError("Body structure changed")
    return paras,text(article.find("front/article-meta/abstract"))

def export(root,summary,name):
    all_rows=[]
    for item in summary:
        p=item["paper"]
        for hit in item["hits"]:
            all_rows.append({**{k:p[k] for k in ("pmcid","doi","title")},**hit})
    fields=["pmcid","doi","title","passage","section","kind","status","reported","computed","stat","df","lower","upper","expression","start","end","reason"]
    def safe(value):
        if isinstance(value,str) and value.lstrip().startswith(("=","+","-","@")):
            return "'"+value
        return value
    with (root/(name+".csv")).open("w",encoding="utf-8-sig",newline="") as stream:
        wr=csv.DictWriter(stream,fieldnames=fields)
        wr.writeheader()
        for row in all_rows:
            wr.writerow({k:safe(v) for k,v in row.items()})
    print("Papers",len(summary),"with checks",sum(bool(r["hits"]) for r in summary),"checks",len(all_rows),Counter(h["status"] for h in all_rows),Counter(h["kind"] for h in all_rows))

def annotate(paras,hits):
    byid={p["id"]:p for p in paras}
    return [dict(h,section=byid[h["passage"]]["section"],
                 expression=byid[h["passage"]]["text"][h["start"]:h["end"]]) for h in hits]

def preview(root):
    result=[]
    for paper in locked(root):
        paras,_=extract(root,paper)
        hits=annotate(paras,check.run(paras))
        result.append({"paper":paper,"hits":hits})
    write(root/"preflight.json",result)
    export(root,result,"preflight")
    for row in result:
        for h in row["hits"]:
            if h["status"]=="flip":
                print(row["paper"]["pmcid"],h["passage"],h["expression"][:130],h["computed"],h["section"][:60])

if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("root",type=Path)
    preview(p.parse_args().root)
