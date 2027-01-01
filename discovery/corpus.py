"""Lock a cohort without inspecting the outcomes of any statistical tests."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
import hashlib
import json
import re
import time
import xml.etree.ElementTree as ET

QUERY = 'JOURNAL:"Front Psychol" AND FIRST_PDATE:[2025-01-01 TO 2026-11-30] AND OPEN_ACCESS:y AND TITLE_ABS:experiment AND (BODY:"ANOVA" OR BODY:"analysis of variance") sort_date:y'
API = "https://www.ebi.ac.uk/europepmc/webservices/rest/"
OA = "https://pmc-oa-opendata.s3.amazonaws.com/"
RULE = ("First unique open-access research articles in Europe PMC date order with a verified DOI, "
        "available body and at least one recognizable test notation in body prose. "
        "No test or reported significance is evaluated during selection.")
NOTATION = re.compile(r"(?<!\w)(?:[FfTtrRχXx](?:²|2)?\s*[(（]\s*\d|[zZ]\s*[=＝]\s*[-−+]?[.\d])")
MAX = 9_000_000

def now():
    return datetime.now(timezone.utc).isoformat()

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def write(path, value):
    temp = path.with_suffix(path.suffix + ".part")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    temp.replace(path)

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def get(url, tries=2, timeout=23):
    for i in range(tries):
        try:
            with urlopen(Request(url, headers={"User-Agent":"AdaptiveReplicationEngine/0.1.1 research-check"}), timeout=timeout) as r:
                data = r.read(MAX+1)
                if len(data)>MAX:
                    raise ValueError("size limit exceeded")
                return data
        except (URLError, TimeoutError, OSError) as ex:
            if i == tries-1 or isinstance(ex, HTTPError) and ex.code in (400,403,404):
                raise
            time.sleep(1.5*(i+1))

def xml(raw):
    if b"<!ENTITY" in raw:
        raise ValueError("entity declaration")
    return ET.fromstring(raw)

def text(el):
    if el is None:
        return ""
    def flatten(e):
        if e.tag=="xref" and e.get("ref-type")=="bibr":
            return " "
        if e.tag in ("table-wrap","fig","ref-list","supplementary-material"):
            return " "
        if e.tag=="alternatives":
            math=e.find("{http://www.w3.org/1998/Math/MathML}math")
            if math is not None:
                return flatten(math)
            return flatten(e[0]) if len(e) else ""
        value=(e.text or "")+"".join(flatten(ch)+(ch.tail or "") for ch in e)
        if e.tag in ("sup","{http://www.w3.org/1998/Math/MathML}msup") and value.strip()=="2":
            return "²"
        return value
    return " ".join(flatten(el).replace("\u200b","").split())

def paragraphs(article):
    body=article.find("body")
    if body is None:
        return []
    out=[]
    def walk(parent, section):
        for child in parent:
            if child.tag=="p":
                s=text(child)
                if s:
                    out.append({"id":f"p{len(out)+1}","section":section,"text":s})
            elif child.tag in ("sec","list","list-item","boxed-text","disp-quote"):
                title=text(child.find("title"))
                walk(child," / ".join(v for v in (section,title) if v))
    walk(body,"")
    return out

def source(pmcid):
    listing=xml(get(OA+"?list-type=2&prefix="+pmcid+".", timeout=12))
    versions=[]
    for key in listing.findall(".//{*}Key"):
        m=re.fullmatch(r"("+pmcid+r"\.(\d+))/\1\.xml",key.text or "")
        if m:
            versions.append((int(m[2]),key.text))
    if not versions:
        raise ValueError("no archived XML")
    return OA+max(versions)[1]

def collect_one(root, meta):
    pmc=meta.get("pmcid","")
    doi=meta.get("doi","").lower()
    info={k:meta.get(k) for k in ("pmcid","doi","title","firstPublicationDate","authorString")}
    if not re.fullmatch("PMC[0-9]+",pmc) or not doi or meta.get("isOpenAccess")!="Y":
        return dict(info, skip="no open-access PMCID or DOI")
    base=root/"xml"/pmc
    file=base.with_suffix(".xml")
    receipt=base.with_suffix(".json")
    try:
        if file.exists() and receipt.exists():
            rec=read(receipt)
            data=file.read_bytes()
            if digest(data)!=rec["sha256"]:
                raise ValueError("cached XML changed")
        else:
            try:
                url=source(pmc)
                data=get(url)
            except (ValueError,ET.ParseError,OSError):
                url=API+pmc+"/fullTextXML"
                data=get(url,1,48)
            rec={"url":url,"sha256":digest(data),"retrieved":now()}
            file.write_bytes(data)
            write(receipt,rec)
        info.update(rec)
        doc=xml(data)
        if doc.get("article-type")!="research-article":
            return dict(info, skip="not original research")
        meta=doc.find("front/article-meta")
        if meta is None or text(meta.find("article-id[@pub-id-type='doi']")).lower()!=doi:
            return dict(info,skip="DOI mismatch")
        info["license"]=text(meta.find("permissions/license"))[:450]
        paras=paragraphs(doc)
        info["paragraphs"]=len(paras)
        info["notation"]=sum(len(NOTATION.findall(p["text"])) for p in paras)
        if not info["notation"]:
            return dict(info,skip="no recognized statistic notation in prose")
        return info
    except (ET.ParseError,ValueError,OSError) as e:
        return dict(info,skip=f"{type(e).__name__} {str(e)[:120]}")

def acquire(root, size):
    root.mkdir(exist_ok=True,parents=True)
    (root/"xml").mkdir(exist_ok=True)
    lock=root/"cohort.json"
    if lock.exists():
        raise ValueError("Cohort already locked. Use a new directory for a new cohort.")
    plan=root/"search.json"
    if not plan.exists():
        url=API+"search?"+urlencode(dict(query=QUERY,format="json",pageSize=500))
        hits=json.loads(get(url,timeout=65))
        write(plan,{"url":url,"created":now(),"rule":RULE,"size":size,"hits":hits["hitCount"],"records":hits["resultList"]["result"]})
    frame=read(plan)
    if frame["size"]!=size or frame["rule"]!=RULE:
        raise ValueError("Cannot change an existing sampling plan")
    seen=set()
    selected=[]
    skipped=[]
    pool=frame["records"]
    pos=0
    with ThreadPoolExecutor(max_workers=5) as workers:
        while pos<len(pool) and len(selected)<size:
            block=pool[pos:pos+min(10,size-len(selected))]
            pos+=len(block)
            for info in workers.map(lambda r:collect_one(root,r),block):
                if "skip" not in info and info["doi"].lower() in seen:
                    info["skip"]="duplicate DOI"
                if info.get("skip"):
                    skipped.append(info)
                else:
                    selected.append(info)
                    seen.add(info["doi"].lower())
            write(root/"intake.json",{"selected":selected,"excluded":skipped})
            print(f"Eligible {len(selected)} / {size}, considered {pos}, excluded {len(skipped)}",flush=True)
            if not selected and pos>=10:
                raise RuntimeError("No eligible records in first block. Inspect intake.json")
    if len(selected)!=size:
        raise RuntimeError("Not enough eligible records")
    write(lock,{"query":QUERY,"rule":RULE,"locked":now(),"frame_hash":digest(plan.read_bytes()),"papers":selected,"excluded":skipped})
    print("Locked",digest(lock.read_bytes()))

def checked_xml(root, paper):
    if not re.fullmatch("PMC[0-9]+",paper["pmcid"]):
        raise ValueError("Invalid article ID")
    file=root/"xml"/(paper["pmcid"]+".xml")
    if not file.exists():
        url=paper["url"]
        if not url.startswith((OA,API)):
            raise ValueError("Untrusted article source")
        data=get(url)
        if digest(data)!=paper["sha256"]:
            raise ValueError("Remote article changed")
        file.parent.mkdir(exist_ok=True,parents=True)
        file.write_bytes(data)
    content=file.read_bytes()
    if digest(content)!=paper["sha256"]:
        raise ValueError("Input changed for "+paper["pmcid"])
    return xml(content)

if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path)
    parser.add_argument("--count",type=int,default=100,choices=range(1,501),metavar="1..500")
    opts=parser.parse_args()
    acquire(opts.root,opts.count)
