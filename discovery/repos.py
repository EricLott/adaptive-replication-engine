"""Find public repository links in PMC papers and inventory public file metadata.

Offline by default. --incoming uses XML files as they arrive. Omit it once
the cohort is locked. --zenodo N and --github N authorize up to N new GETs
per service. OSF links are recorded only. No keys, file downloads or execution.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError

from corpus import MAX, xml, digest, now, read, write

PROVIDERS = {
    "github": re.compile(r"(?<![\w.])github\.com/([a-z0-9][a-z0-9-]{0,38}/[a-z0-9_.-]{1,100})(?![\w-])",re.I),
    "zenodo": re.compile(r"(?:10\.5281/zenodo\.|(?<![\w.])zenodo\.org/records?/)([1-9][0-9]{2,10})(?!\d)",re.I),
    "osf": re.compile(r"(?<![\w.])osf\.io/(?:registrations/)?([a-z0-9]{5})(?!\w)",re.I)
}
FORMATS = {
    "data": set("csv tsv sav zsav sas7bdat dta xlsx xls ods rds parquet feather spss".split()),
    "code": set("r rmd qmd m py ipynb jl do sps sas stata jasp".split()),
    "mixed": set("mat rdata rda omv".split()),
    "archive": set("zip tar gz tgz bz2 7z rar".split()),
}
DATA = re.compile(r"\b(?:data(?:sets?)?|dataset\w*|raw|observations|responses)\b",re.I)
CODE = re.compile(r"\b(?:codes?|scripts?|analys[ie]s|syntax|software|notebooks?|python)\b",re.I)
SHARE = re.compile(r"\b(?:available|access\w*|shar\w*|deposit\w*|availab\w*|repositor\w*|upload\w*|archiv\w*)\b",re.I)
XHREF = "{http://www.w3.org/1999/xlink}href"

def locate(doc):
    """Inspect prose and declarations, excluding bibliographies."""
    links = {}
    def walk(node, statement=False):
        if node.tag in ("ref-list","ref","references"): return
        if node.tag in ("sec","notes","custom-meta","data-availability"):
            title = node.findtext("title","")+" "+node.findtext("meta-name","")+" "+node.get("sec-type","")
            statement |= bool(re.search("availability|accessibility|open (?:science|practices)|data.avail|data.sharing",title,re.I))
        if node.tag in ("p","meta-value","fn","data-availability","ext-link","uri","related-object"):
            context=" ".join(node.itertext())
            addresses=" ".join(e.get(XHREF,"") for e in node.iter())
            haystack=addresses+" "+context
            normalized=haystack.lower()
            if not any(host in normalized for host in ("zenodo","osf.io/","github.com/")):
                return
            data,code,shared=map(lambda pattern: bool(pattern.search(context)),[DATA,CODE,SHARE])
            relevance = 5*statement + 4*data + 2*code + 2*shared
            for site,pattern in PROVIDERS.items():
                for m in pattern.finditer(haystack):
                    key=m[1].rstrip(".")
                    if site=="github":
                        key=re.sub(r"\.git$","",key,flags=re.I)
                        if key.endswith("/") or key.split("/")[0].lower() in {"topics","orgs","users","settings","sponsors","marketplace"}: continue
                    else:
                        key=key.lower()
                    ident=(site,key.lower())
                    if ident not in links or links[ident]["relevance"]<relevance:
                        links[ident]=dict(site=site,key=key,statement=statement,mentions_data=data,mentions_code_or_analysis=code,relevance=relevance)
            return
        for child in node:
            walk(child,statement)
    walk(doc)
    return sorted(links.values(),key=lambda r:-r["relevance"])

def file_type(name):
    suffix=name.lower().rsplit(".",1)[-1]
    return next((k for k,values in FORMATS.items() if suffix in values),"other")

def listing(site,key):
    if site=="github":
        url=f"https://api.github.com/repos/{key}/git/trees/HEAD?recursive=1"
    elif site=="zenodo":
        url=f"https://zenodo.org/api/records/{key}"
    else:
        raise ValueError(site)
    result={"url":url,"time":now(),"site":site,"key":key}
    try:
        with urlopen(Request(url,headers={"User-Agent":"AdaptiveReplicationEngine/0.1.1 research-check"}),timeout=16) as response:
            raw=response.read(MAX+1)
            if len(raw)>MAX: raise ValueError("Metadata size limit")
            if response.headers.get("x-ratelimit-remaining"):
                result["remaining"]=int(response.headers["x-ratelimit-remaining"])
        obj=json.loads(raw)
        result["sha256"]=digest(raw)
        if site=="github":
            result.update(tree=obj["sha"],truncated=obj["truncated"])
            files=[dict(name=i["path"],size=i.get("size"),sha=i["sha"]) for i in obj["tree"] if i["type"]=="blob" and i.get("mode")!="120000"]
        else:
            meta=obj["metadata"]
            result.update(doi=obj.get("doi"),id=obj["id"],title=meta.get("title"),access=meta.get("access_right"),license=meta.get("license"))
            files=[dict(name=i["key"],size=i.get("size"),checksum=i.get("checksum")) for i in obj.get("files",[])]
        for f in files: f["type"]=file_type(f["name"])
        result.update(status="listed",counts=Counter(f["type"] for f in files),files=files)
    except HTTPError as exc:
        result.update(status="HTTP "+str(exc.code))
    except (OSError,ValueError,TypeError,KeyError) as exc:
        result.update(status="unavailable",reason=str(exc)[:100])
    return result

def classify(root,out,incoming):
    if incoming:
        papers=[{"pmcid":f.stem} for f in sorted((root/"xml").glob("PMC*.xml"))]
    else:
        papers=read(root/"cohort.json")["papers"]
    items={}
    for paper in papers:
        pmc=paper["pmcid"]
        if not re.fullmatch("PMC[0-9]+",pmc): raise ValueError("Invalid PMCID")
        raw=(root/"xml"/(pmc+".xml")).read_bytes()
        if paper.get("sha256") and paper["sha256"]!=digest(raw): raise ValueError("Source changed: "+pmc)
        try:
            items[pmc]=locate(xml(raw))
        except (SyntaxError,ValueError):
            if not incoming: raise
    write(out/"links.json",items)
    return items

def summarize(links):
    """Count distinct papers and repository identifiers without counting duplicate citations twice."""
    def totals(items):
        return {"papers":len({p for p,r in items}),
                "repositories":len({(r["site"],r["key"].lower()) for p,r in items}),
                "paper_repository_links":len(items)}
    summary={"papers":len(links)}
    for name in ("combined",*PROVIDERS):
        entries=[(pmc,r) for pmc,rows in links.items() for r in rows if name=="combined" or name==r["site"]]
        tried=[pair for pair in entries if pair[1]["status"]!="link_only"]
        listed=[pair for pair in tried if pair[1]["status"]=="listed"]
        pairs=[(p,r) for p,r in listed if all(r["counts"].get(k) for k in ("data","code"))]
        summary[name]={"links":totals(entries),"attempted":totals(tried),"listed":totals(listed),
                       "nonempty_file_lists":totals([pair for pair in listed if pair[1]["counts"]]),
                       "same_listing_data_code_extensions":totals(pairs)}
    return summary

def inspect(root,out,incoming,budgets,priority):
    cache=out/"listings"
    cache.mkdir(parents=True,exist_ok=True)
    links=classify(root,out,incoming)
    weights={pmc:len(priority)-i for i,pmc in enumerate(priority)}
    candidates={}
    for pmc,rows in links.items():
        for row in rows:
            site,key=row["site"],row["key"]
            ident=(site,key.lower())
            row["status"]="link_only"
            if site=="osf": continue
            path=cache/(digest((site+" "+key.lower()).encode())+".json")
            row["metadata"]=path.relative_to(out).as_posix()
            rank=(weights.get(pmc,0) if row["relevance"]>=4 else 0,row["relevance"])
            if ident not in candidates or rank>candidates[ident][0]:
                candidates[ident]=(rank,site,key,path)
    print("Papers",len(links),"links",dict(Counter(i["site"] for v in links.values() for i in v)),flush=True)
    for rank,site,key,path in sorted(candidates.values(),key=lambda r:r[0],reverse=True):
        if path.exists() or not budgets[site] or rank[1]<4 and not rank[0]: continue
        rec=listing(site,key)
        write(path,rec)
        budgets[site]-=1
        print(site,key,rec["status"],dict(rec.get("counts",{})),flush=True)
        if rec.get("remaining",100)<=5 or rec["status"] in {"HTTP 403","HTTP 429"}:
            budgets[site]=0
        time.sleep(.6)
    pairs=[]
    for pmc,rows in links.items():
        for row in rows:
            if "metadata" not in row: continue
            path=out/row["metadata"]
            if not path.exists():
                row.pop("metadata")
                continue
            rec=read(path)
            row["status"]=rec["status"]
            counts=row["counts"]=rec.get("counts",{})
            if counts.get("data") and counts.get("code"):
                pairs.append({"pmcid":pmc,**row})
    write(out/"links.json",links)
    write(out/"pairs.json",pairs)
    summary=summarize(links)
    summary["scope"]="incoming" if incoming else digest((root/"cohort.json").read_bytes())
    summary["limits"]="File extensions only. A mention does not prove availability or relevance. OSF links are not requested."
    write(out/"summary.json",summary)
    print("Papers linked to listings with data and code extensions",len(set(x["pmcid"] for x in pairs)))

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path)
    parser.add_argument("--out",type=Path)
    parser.add_argument("--incoming",action="store_true")
    parser.add_argument("--github",type=int,default=0)
    parser.add_argument("--zenodo",type=int,default=0)
    parser.add_argument("--priority",nargs="+",default=[],help="Check links in these papers first, in the supplied order")
    a=parser.parse_args()
    if not 0<=a.github<=50 or not 0<=a.zenodo<=110: parser.error("Limit GitHub to 50 and Zenodo to 110 requests per run")
    inspect(a.root,a.out or a.root/"repos",a.incoming,{"github":a.github,"zenodo":a.zenodo},a.priority)
