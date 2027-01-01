"""Make a stand-alone HTML evidence viewer from a recorded batch. No network requests."""
from collections import Counter
from pathlib import Path
from html import escape as e
import argparse
import json
import re
from corpus import read,digest


def validate(root):
    run=read(root/"run.json")
    for filename,key in [("cohort.json","cohort_sha256"),("results.json","results_sha256")]:
        if digest((root/filename).read_bytes())!=run[key]:
            raise ValueError("Digest mismatch for "+filename)
    data=read(root/"results.json")
    cohort=read(root/"cohort.json")
    if [r["paper"] for r in data]!=cohort["papers"] or any(r["signature"]!=run["signature"] for r in data):
        raise ValueError("Cohort or procedure changed")
    notes=read(root/"review.json") if (root/"review.json").exists() else {}
    if notes and notes["cohort_sha256"]!=run["cohort_sha256"]:
        raise ValueError("The interpretation is for a different cohort")
    return data,cohort,notes,run


def num(value):
    if value is None:
        return "—"
    return f"{value:.7g}"

def build(root):
    data,cohort,notes,run=validate(root)
    checks=[h for r in data for h in r["hits"]]
    counts=Counter(h["status"] for h in checks)
    grouped={r["paper"]["pmcid"]:r for r in data}
    if not data:
        raise ValueError("No results")
    for pmc,r in grouped.items():
        if not re.fullmatch("PMC[0-9]+",pmc) or not re.fullmatch(r"10\.\d{4,9}/[A-Za-z0-9._;()/-]+",r["paper"]["doi"]):
            raise ValueError("Unknown article ID")
    cards=[]
    for i,c in enumerate(notes.get("cases",[]),1):
        pmc=c["pmcid"]
        r=grouped[pmc]
        title=e(r["paper"]["title"])
        doi=r["paper"]["doi"]
        tests=[]
        for passage,kind,stat in c["keys"]:
            found=[h for h in r["hits"] if (h["passage"],h["kind"],h["stat"])==(passage,kind,stat)]
            if len(found)!=1 or found[0]["status"] not in ("flip","mismatch"):
                raise ValueError("Case requires renewed review")
            h=found[0]
            metric="p" if h["kind"]=="F" else "partial η²"
            display = f"{stat:.3f}" if h["kind"]=="F" else f"{stat:g}"
            tests.append(f'<tr><td>F = {display}</td><td>{e(h["reported"])}</td><td>{num(h["computed"])}</td></tr>')
        cards.append(f'''<article><div class="eyebrow">0{i} &nbsp; / &nbsp; {e(c["tag"])}</div>
<h3>{e(c["title"])}</h3><p>{e(c["summary"])}</p>
<table><thead><tr><th>Test</th><th>Printed {metric}</th><th>Implied</th></tr></thead><tbody>{"".join(tests)}</tbody></table>
<details><summary>What changes?</summary><p>{e(c["meaning"])}</p><p><b>Next check</b> &nbsp; {e(c["action"])}</p></details>
<div class="source">{e(c["source"])}<br><a href="https://www.frontiersin.org/journals/psychology/articles/{doi}/pdf#page={int(c["pages"])}">{title}</a></div>
<a class="lookup" href="#{pmc}">Inspect recorded tests ↓</a></article>''')
    for case in notes.get("replications",[]):
        pmc=case["pmcid"]
        paper=grouped[pmc]["paper"]
        if case["source_sha256"]!=paper["sha256"]:
            raise ValueError("Source article changed. Review the reconstruction.")
        rows="".join("<tr>"+"".join("<td>"+e(x)+"</td>" for x in line)+"</tr>" for line in case["rows"])
        cards.append(f'''<article><div class="eyebrow">{e(case["tag"])}</div>
<h3>{e(case["title"])}</h3><p>{e(case["summary"])}</p>
<table><tbody>{rows}</tbody></table>
<details><summary>What changes?</summary><p>{e(case["meaning"])}</p></details>
<div class="source"><a href="https://doi.org/{paper['doi']}">{e(paper['title'])}</a></div>
<a class="lookup" href="#{pmc}">Inspect the numerical screen ↓</a></article>''')
    tests=["flip","mismatch","review","consistent"]
    chips="".join(f'<span class="label {k}">{n:,} {label}</span>' for k,n,label in
        zip(tests,[counts[k] for k in tests],["threshold signals","other mismatches","require review","compatible"]))
    detail_count=sum(any(h["status"] in tests[:2] for h in r["hits"]) for r in data)
    replays=sum(bool(r.get("trace",{}).get("replay")) for r in data)
    values=[(len(data),"Papers in cohort"),(len(checks),"Numerical checks"),(detail_count,"Papers with signals"),(replays,"Papers replayed")]
    boxes="".join(f"<div><strong>{n:,}</strong>{label}</div>" for n,label in values)
    archive=json.dumps([{"id":p["pmcid"],"date":p["firstPublicationDate"],"doi":p["doi"],"title":p["title"],
              "author":p["authorString"],"hash":p["sha256"],"trace":r.get("trace",{}),"hits":r["hits"],
              "error":r.get("error"),"note":notes.get("context",{}).get(p["pmcid"]),"model":r.get("model",{}),
              "license":p.get("license","")} for r in data for p in [r["paper"]]],ensure_ascii=False,allow_nan=False).replace("<","\\u003c")
    extra="".join(f'<a href="{file}">{label}</a>' for file,label in [("Findings.md","Case notes"),("independent.json","Independent checks"),("effects.json","Reconstruction"),("related.json","Notice search")] if (root/file).exists())
    header=notes.get("heading","Reviewed cases" if cards else "Screening results")
    model_count=sum(r.get("model",{}).get("stage")=="proposed" for r in data)
    extra+="".join(f'<a href="{file}">{label}</a>' for file,label in [("availability.csv","Resources"),("Gemini.md","Gemini features")] if (root/file).exists())
    args={"title":e(header),"cards":"".join(cards),"archive":archive,"boxes":boxes,"chips":chips,"version":e(run["engine"]),
          "date":e(run["completed"][:10]),"note":e(notes.get("scope","Machine screen. Confirm methods and interpretation before using any result.")),
          "query":e(cohort["query"]),"rule":e(cohort["rule"]),"extra":extra,"excluded":str(len(cohort["excluded"])),
          "considered":str(len(data)+len(cohort["excluded"])),"blocked":str(run["blocked"]),"model":str(model_count)}
    layout=Path(__file__).with_name("report.html").read_text(encoding="utf-8")
    (root/"index.html").write_text(re.sub(r"@@(\w+)@@",lambda m:args[m[1]],layout),encoding="utf-8")
    print("Created",root/"index.html")

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root",type=Path)
    build(ap.parse_args().root)
