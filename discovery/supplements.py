"""Find and optionally archive small data and code supplements from PMC Open Data.

python discovery/supplements.py ./run-folder
python discovery/supplements.py ./run-folder --fetch PMC000000
The first command lists assets, the second saves selected, bounded public files
as inert bytes. No archive members are extracted or executed.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import io
from pathlib import Path, PurePosixPath
import re
from urllib.parse import quote
from zipfile import BadZipFile, ZipFile

from corpus import OA, digest, get, xml, read, write, now, text

HREF = "{http://www.w3.org/1999/xlink}href"
ID = re.compile(r"PMC[0-9]+")
DATA = {"csv","tsv","sav","dta","xlsx","xls","ods","rds","rdata","dat","jasp","omv","por","spss","feather","parquet"}
CODE = {"r","py","rmd","qmd","ipynb","m","sps","sas","do","rscript","jl","stan"}
CODE_TEXT = re.compile(r"\b(?:scripts?|codes?|syntax|programming|rmarkdown|notebook)\b",re.I)
DATA_TEXT = re.compile(r"\b(?:data|datasets?|observations?|raw|databases?)\b",re.I)
EXCLUDE = re.compile(r"\b(?:sound|audio|music|songs?|stimuli|videos?|images?|recordings?)\b",re.I)
LIMIT = 5_000_000

def classify(name, caption=""):
    extension=PurePosixPath(name).suffix.lower().lstrip(".")
    if extension in CODE:
        return ["code"]
    if extension in DATA:
        return ["data"]
    if extension not in ("zip","txt","docx","html","pdf","gz","tar","7z","rar","json"):
        return []
    tags=[]
    if CODE_TEXT.search(caption):
        tags.append("code")
    if DATA_TEXT.search(caption):
        tags.append("data")
    if not tags and extension=="zip":
        tags=["archive"]
    return tags

def listing(folder, pmc):
    if not ID.fullmatch(pmc):
        raise ValueError("Invalid article identifier")
    cache=folder/"s3.json"
    url=OA+"?list-type=2&prefix="+pmc+"."
    if cache.exists():
        data=read(cache)
        if data["url"]!=url:
            raise ValueError("Listing identity changed")
        return data
    raw=get(url,timeout=20)
    doc=xml(raw)
    if doc.findtext("{*}IsTruncated")=="true":
        raise ValueError("Listing has more than one page")
    result={}
    for obj in doc.findall("{*}Contents"):
        path=obj.findtext("{*}Key")
        if re.fullmatch(pmc+r"\.[0-9]+/[^/\\]+",path):
            result[path]=int(obj.findtext("{*}Size"))
    data={"url":url,"date":now(),"sha256":digest(raw),"objects":result}
    folder.mkdir(parents=True,exist_ok=True)
    write(cache,data)
    return data

def describe(doc):
    labels={}
    for el in doc.findall(".//supplementary-material"):
        caption=" ".join(text(el.find(key)) for key in ("label","caption")).strip()
        for n in el.iter():
            href=n.get(HREF,"")
            if href and "/" not in href and "\\" not in href and classify(href,caption):
                labels[href]=caption
    return labels

def article(root,meta):
    pmc=meta["pmcid"]
    if not ID.fullmatch(pmc):
        raise ValueError("Invalid article identifier")
    raw=(root/"xml"/(pmc+".xml")).read_bytes()
    if digest(raw)!=meta["sha256"]:
        raise ValueError("Article changed")
    doc=xml(raw)
    if text(doc.find("front/article-meta/article-id[@pub-id-type='doi']")).lower()!=meta["doi"].lower():
        raise ValueError("DOI changed")
    return doc

def inventory(root,meta):
    pmc=meta["pmcid"]
    doc=article(root,meta)
    labels=describe(doc)
    record={"pmcid":pmc,"doi":meta["doi"],"title":meta["title"],"article_sha256":meta["sha256"],"files":[]}
    if not labels:
        return dict(record,status="no qualifying caption or file")
    try:
        index=listing(root/"assets"/pmc,pmc)
        m=re.fullmatch(re.escape(OA)+r"("+pmc+r"\.[0-9]+)/\1\.xml",meta["url"])
        if not m:
            return dict(record,status="source is not a pinned S3 XML")
        prefix=m.group(1)+"/"
        for name,caption in labels.items():
            key=prefix+name
            if key in index["objects"]:
                record["files"].append({"name":name,"caption":caption[:240],"tags":classify(name,caption),
                                        "size":index["objects"][key],"key":key})
        record["status"]="listed" if record["files"] else "supplement absent from listing"
    except (OSError,ValueError) as ex:
        record["status"]="failed"
        record["error"]=str(ex)[:160]
    return record

def inspect_archive(raw):
    try:
        with ZipFile(io.BytesIO(raw)) as arc:
            infos=arc.infolist()
            if len(infos)>5000:
                return {"error":"too many archive entries"}
            entries=[{"path":m.filename,"size":m.file_size,"tags":classify(m.filename)} for m in infos
                     if not m.is_dir() and not m.filename.startswith("__MACOSX/") and not m.filename.startswith(".")]
            return {"files":entries,"tags":sorted({tag for m in entries for tag in m["tags"]})}
    except (BadZipFile,ValueError) as ex:
        return {"error":str(ex)[:160]}

def fetch(root,item):
    pmc=item["pmcid"]
    folder=root/"assets"/pmc
    budget=15_000_000
    records=[]
    for f in item["files"]:
        ext=PurePosixPath(f["name"]).suffix.lower().lstrip(".")
        if ext not in DATA|CODE|{"zip","txt","json"} or f["size"]>min(budget,LIMIT) or f["size"]<1:
            continue
        if ext=="zip" and EXCLUDE.search(f["caption"]+" "+item["title"]):
            continue
        if not re.fullmatch(pmc+r"\.[0-9]+/[^/\\]+",f["key"]):
            raise ValueError("Unexpected key")
        budget-=f["size"]
        target=folder/(digest(f["key"].encode())[:20]+".blob")
        url=OA+quote(f["key"])
        cache=target.with_suffix(".json")
        try:
            if target.exists() and cache.exists():
                saved=read(cache)
                if saved["url"]!=url or digest(target.read_bytes())!=saved["sha256"]:
                    raise ValueError("Cached file changed")
            else:
                raw=get(url,timeout=30)
                if len(raw)!=f["size"]:
                    raise ValueError("Changed size")
                saved=dict(f,pmcid=pmc,doi=item["doi"],url=url,sha256=digest(raw),file=target.name,retrieved=now())
                if ext=="zip":
                    saved["archive"]=inspect_archive(raw)
                target.write_bytes(raw)
                write(cache,saved)
            records.append(saved)
        except (OSError,ValueError) as ex:
            records.append(dict(f,error=str(ex)[:120]))
    write(folder/"retrieved.json",records)
    return records

def run(root, requested, offline):
    plan=read(root/("cohort.json" if (root/"cohort.json").exists() else "intake.json"))
    papers=plan.get("papers",plan.get("selected"))
    folder=root/"assets"
    folder.mkdir(parents=True,exist_ok=True)
    if requested:
        subset=[p for p in papers if p["pmcid"] in requested]
        if {p["pmcid"] for p in subset}!=set(requested):
            raise ValueError("Requested papers must belong to the cohort")
        for meta in subset:
            item=inventory(root,meta)
            saved=fetch(root,item) if item["status"]=="listed" else []
            print(item["pmcid"],item["status"],len(saved),"files")
            for row in saved:
                print(row["name"],row.get("file"),row.get("error") or row.get("archive",{}).get("tags",row["tags"]))
        return
    if offline:
        rows=[{"pmcid":p["pmcid"],"files":describe(article(root,p))} for p in papers]
        print("Qualifying file or caption present",sum(bool(r["files"]) for r in rows),"of",len(rows))
        write(folder/"captions.json",rows)
        return
    with ThreadPoolExecutor(max_workers=3) as pool:
        results=list(pool.map(lambda p: inventory(root,p),papers))
    for r in results:
        r["file_tags"]=sorted({tag for f in r["files"] for tag in f["tags"]})
    write(folder/"catalog.json",results)
    print(Counter(r["status"] for r in results))
    print(Counter(tuple(r["file_tags"]) for r in results if r["files"]))
    for row in results:
        if {"data","code"}.issubset(row["file_tags"]):
            print(row["pmcid"],row["title"][:80])

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root",type=Path)
    how=ap.add_mutually_exclusive_group()
    how.add_argument("--fetch",nargs="+")
    how.add_argument("--offline",action="store_true")
    args=ap.parse_args()
    run(args.root,args.fetch,args.offline)
