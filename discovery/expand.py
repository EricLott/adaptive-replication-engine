"""Screen the full search frame for public resources. Freeze a new cohort without ranking by outcome."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
import http.client
from threading import local
import re
import time
from corpus import OA, xml, read, write, now, digest, Path, text, paragraphs, MAX
from frame import queries
import check

session = local()
RULE = ("Exclude the first pilot by DOI and PMCID, duplicates, non-research or retracted articles and out-of-scope topics. "
        "Require at least one pair recognized by the scanner. Rank by availability language and archive indicators only. "
        "Ties use fixed search order. Do not use decisions, effect size or direction in selection.")
BAD = re.compile(r"\b(?:virus|viral|pathogen\w*|bacterial|bacteria|genetics?|genetic|genome\w*|infection|microbiome|cancer|mouse|mice|rat|rats|zebrafish|patients?|clinical trial|vaccine\w*|chemotherapy|tumou?r|proteins?|PCR|transgenic|antibiotic\w*|HIV|SARS|RNA|DNA|neurons?|genotyp\w*|transcri\w*omics|retraction|correction|erratum)\b",re.I)
LINK = re.compile(r'(?:osf\.io|github\.com|(?:doi\.org/10\.5281/)?zenodo(?:\.org|\.\d)|figshare\.com|dataverse\.|datadryad\.org|10\.5061/dryad|10\.6084/m9|10\.7910/DVN|github\.io|openneuro\.org)',re.I)
CODE = re.compile(r'\b(?:code and data|data and code|data and (?:analysis|R) (?:scripts?|code)|data and scripts?|analysis (?:scripts?|code|syntax)|analyses? scripts?|R (?:scripts?|code)|RStudio scripts?|SPSS syntax|source code|code for (?:the )?(?:data )?analys\w*|code availability|analysis files?|analytic code|scripts? (?:and|for) (?:the )?(?:data|analys\w*)|statistical code|analysis pipeline)\b',re.I)
DATA = re.compile(r'\b(?:raw data|data set|datasets?|data and code|code and data|data and (?:analysis|scripts?|materials?)|data (?:are|is|can be|have been|used|availability|and materials)|all (?:relevant )?data|data files?|experiment(?:al)? data|open data|behaviou?ral data)\b',re.I)
FILE = re.compile(r'\.(?:csv|tsv|dat|sav|rdata|xls[x]?|dta|mat|ods)\b',re.I)
SCRIPT = re.compile(r'\.(?:r|rmd|do|sps|ipynb|py|m|jl)\b',re.I)
def download(path):
    for turn in range(3):
        conn=getattr(session,"conn",None)
        if conn is None:
            conn=http.client.HTTPSConnection("pmc-oa-opendata.s3.amazonaws.com",timeout=15)
            session.conn=conn
        try:
            conn.request("GET","/"+path,headers={"User-Agent":"Adaptive-Replication-Engine/0.1.1 research"})
            res=conn.getresponse()
            raw=res.read(MAX+1)
            if len(raw)>MAX:
                conn.close()
                raise ValueError("oversize file")
            if res.status in (429,500,502,503,504):
                raise OSError(str(res.status))
            if res.status!=200:
                raise ValueError("PMC archive response "+str(res.status))
            return raw
        except (OSError,http.client.HTTPException):
            conn.close()
            session.conn=None
            if turn==2:
                raise
            time.sleep(1+turn)
def store_xml(root,pmc):
    path=root/"xml"/(pmc+".xml")
    if path.exists() and path.with_suffix(".json").exists():
        info=read(path.with_suffix(".json"))
        raw=path.read_bytes()
        if digest(raw)!=info["sha256"]:
            raise ValueError("Changed input")
        return info,xml(raw)
    listing=xml(download("?list-type=2&prefix="+pmc+"."))
    keys=[]
    for tag in listing.findall(".//{*}Key"):
        m=re.fullmatch(r"("+pmc+r"\.(\d+))/\1\.xml",tag.text or "")
        if m:
            keys.append((int(m[2]),m[0]))
    if not keys:
        raise ValueError("No archived XML")
    key=max(keys)[1]
    raw=download(key)
    info={"url":OA+key,"retrieved":now(),"sha256":digest(raw)}
    path.write_bytes(raw)
    write(path.with_suffix(".json"),info)
    return info,xml(raw)
def resources(doc):
    attrs="{http://www.w3.org/1999/xlink}href"
    parts=[]
    for sub in [doc.find(k) for k in ("body","back","floats-group","front/article-meta/custom-meta-group")]:
        if sub is None: continue
        for el in sub.iter():
            if el.tag in ("p","supplementary-material","custom-meta"):
                parts.append(" ".join(el.itertext())+" "+" ".join(x.get(attrs,"") for x in el.iter() if x.get(attrs)))
    candidates=[p for p in parts if LINK.search(p) or CODE.search(p) or DATA.search(p) or FILE.search(p) or SCRIPT.search(p)]
    ids=set(m[0].lower() for p in candidates for m in LINK.finditer(p))
    linked=bool(ids)
    code=any(CODE.search(p) or SCRIPT.search(p) for p in candidates)
    data=any(DATA.search(p) or FILE.search(p) for p in candidates)
    together=any((CODE.search(p) or SCRIPT.search(p)) and re.search(r'\bdata(?:sets?)?\b',p,re.I) and (LINK.search(p) or re.search(r"availab|public|deposit|shared|supplement|access|provided",p,re.I)) and not re.search(r"upon request|on request",p,re.I) for p in candidates)
    both=any(FILE.search(p) for p in candidates) and any(SCRIPT.search(p) for p in candidates)
    raw=any(re.search(r"\braw data\b",p,re.I) for p in candidates)
    level="joint statement or file hints" if together or both else "separate data and code hints" if code and data else "data or code hint" if data or code else "archive or search hit"
    score=1000*int(together or both)+300*int(code and data)+90*int(both)+60*int(linked)+25*int(any("osf" not in s for s in ids))+20*int(raw)+10*int(data)+5*int(code)
    return {"score":score,"tier":level,"data_hint":data,"code_hint":code,"raw_hint":raw,"archive_hosts":sorted(ids)}
def inspect(root,info):
    info=info.copy()
    try:
        receipt,doc=store_xml(root,info["pmcid"])
        info.update(receipt)
        if doc.get("article-type")!="research-article":
            return dict(info,skip="not original research")
        front=doc.find("front/article-meta")
        if front is None or text(front.find("article-id[@pub-id-type='doi']")).lower()!=info["doi"].lower():
            return dict(info,skip="DOI mismatch")
        if any("retract" in a.get("related-article-type","") for a in front.findall("related-article")):
            return dict(info,skip="retraction link")
        info["license"]=text(front.find("permissions/license"))[:450]
        paras=paragraphs(doc)
        info["paragraphs"]=len(paras)
        if not any(check.run([p]) for p in paras):
            return dict(info,skip="no supported pair in prose")
        info["availability"]=resources(doc)
        return info
    except Exception as e:
        return dict(info,skip=(type(e).__name__+" "+str(e))[:155])
def freeze(root,prior,size):
    if (root/"cohort.json").exists(): raise ValueError("Cohort already locked")
    (root/"xml").mkdir(exist_ok=True,parents=True)
    prior_rows=read(prior)["papers"]
    old={r["doi"].lower() for r in prior_rows}|{r["pmcid"] for r in prior_rows}
    seen=set()
    candidates=[]
    excluded=[]
    searches=[]
    duplicates=0
    for label,q,_ in queries():
        frame=sorted((root/"frames").glob(label+"[0-9]*.json"))
        if not frame: raise ValueError("Missing search "+label)
        for f in frame:
            page=read(f)
            if page["query"]!=q: raise ValueError("Query changed")
            searches.append({"file":f.name,"hash":digest(f.read_bytes()),"url":page["url"],"hits":page["hits"],"page_size":len(page["records"])})
            for r in page["records"]:
                info={k:(r.get(k) or "") for k in ("pmcid","doi","title","authorString","firstPublicationDate","journalTitle")}
                info["frame"]=label
                pmc=info["pmcid"]
                doi=info["doi"].lower()
                if not re.fullmatch("PMC[0-9]+",pmc) or not doi or r.get("isOpenAccess")!="Y":
                    excluded.append(dict(info,skip="missing public ID"))
                elif doi in seen or pmc in seen:
                    duplicates+=1
                else:
                    seen.update([pmc,doi])
                    if doi in old or pmc in old: excluded.append(dict(info,skip="first pilot"))
                    elif BAD.search(info["title"]) or "retract" in r.get("pubType","").lower(): excluded.append(dict(info,skip="topic or notice filter"))
                    else: candidates.append(info)
    print("Input",len(candidates),"early exclusions",len(excluded),"duplicates",duplicates,flush=True)
    plan={"size":size,"prior_sha256":digest(prior.read_bytes()),"rule":RULE,"queries":[q for _,q,_ in queries()],"duplicates":duplicates,"frames":searches,"candidates":candidates}
    if (root/"search.json").exists() and read(root/"search.json")!=plan:
        raise ValueError("Search manifest changed")
    write(root/"search.json",plan)
    eligible=[]
    with ThreadPoolExecutor(max_workers=6) as workers:
        for i,paper in enumerate(workers.map(lambda p:inspect(root,p),candidates),1):
            if "skip" in paper: excluded.append(paper)
            else: eligible.append(paper)
            if i%100==0 or i==len(candidates):
                write(root/"intake.json",{"selected":eligible,"excluded":excluded})
                print(i,"of",len(candidates),"eligible",len(eligible),"exclusions",Counter(x["skip"] for x in excluded).most_common(3),flush=True)
    eligible.sort(key=lambda r:-r["availability"]["score"])
    if len(eligible)<size:
        raise ValueError("Insufficient papers")
    selected=eligible[:size]
    excluded.extend(dict(e,skip="below ranked cutoff") for e in eligible[size:])
    cohort={"query":"Six Europe PMC psychology and behavior searches, 2016 to November 2026. See search.json.",
            "rule":RULE,"frame_hash":digest((root/"search.json").read_bytes()),"locked":now(),"papers":selected,"excluded":excluded}
    write(root/"cohort.json",cohort)
    print("Locked",len(selected),digest((root/"cohort.json").read_bytes()),Counter(p["availability"]["tier"] for p in selected))
if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path)
    parser.add_argument("prior",type=Path)
    parser.add_argument("--count",type=int,default=1000)
    a=parser.parse_args()
    freeze(a.root,a.prior,a.count)
