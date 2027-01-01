"""Freeze a reproducible frame for the second screen before extracting results."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from corpus import API, Path, get, read, write, now, urlencode, json, digest

def queries():
    filters = ('OPEN_ACCESS:y AND FIRST_PDATE:[2016-01-01 TO 2026-11-30] AND '
        '(BODY:"ANOVA" OR BODY:"t test" OR BODY:"t-test") AND '
        '(TITLE_ABS:psychology OR TITLE_ABS:psychological OR TITLE_ABS:perception OR TITLE_ABS:decision OR TITLE_ABS:cognitive OR TITLE_ABS:attention OR TITLE_ABS:reaction OR TITLE_ABS:memory OR TITLE_ABS:learning OR TITLE_ABS:judgment OR TITLE_ABS:social OR TITLE_ABS:behavioural OR TITLE_ABS:behavioral) AND '
        '(TITLE_ABS:participants OR TITLE_ABS:experiment) AND ')
    statements = '(BODY:"analysis code" OR BODY:"data and code" OR BODY:"analysis scripts" OR BODY:"code and data" OR BODY:"R scripts" OR BODY:"data and scripts" OR BODY:"analysis script" OR BODY:"data and analysis")'
    return [
        ("repository_and_code",filters+'(BODY:"github.com" OR BODY:"zenodo.org" OR BODY:"figshare.com" OR BODY:"dataverse" OR BODY:"dryad") AND '+statements, 3),
        ("supplement_and_code",filters+'(BODY:"S1 Data" OR BODY:"S1 Dataset" OR BODY:"S1 File" OR BODY:"raw data") AND (BODY:"R code" OR BODY:"R script" OR BODY:"analysis code" OR BODY:"analysis scripts" OR BODY:"code and data" OR BODY:"data and code" OR BODY:"S1 Code" OR BODY:"SPSS syntax")',2),
        ("osf_and_code",filters+'BODY:"osf.io" AND '+statements,4),
        ("supplement",filters+'(BODY:"S1 Dataset" OR BODY:"S1 Data" OR BODY:"S1 Code") AND BODY:"ANOVA"',2),
        ("archives",filters+'(BODY:"github.com" OR BODY:"zenodo.org" OR BODY:"figshare.com" OR BODY:"dataverse" OR BODY:"dryad") AND (BODY:"raw data" OR BODY:"analysis code" OR BODY:"source code" OR BODY:"data availability") AND BODY:"ANOVA"',2),
        ("additional",filters+'(BODY:"Open Science Framework" OR BODY:"osf.io") AND BODY:"ANOVA" AND (BODY:"raw data" OR BODY:"data are available" OR BODY:"open data" OR BODY:"data availability")',2)
    ]

def fetch(root,search):
    label,q,pages=search
    cursor="*"
    for i in range(pages):
        path=root/"frames"/(label+str(i)+".json")
        if path.exists():
            meta=read(path)
            if q!=meta["query"] or cursor!=meta["cursor"]:
                raise ValueError("Search specification changed")
        else:
            url=API+"search?"+urlencode(dict(query=q,format="json",pageSize=500,cursorMark=cursor))
            body=get(url,3,80)
            payload=json.loads(body)
            meta={"label":label,"query":q,"url":url,"created":now(),"cursor":cursor,
                  "hash":digest(body),"hits":payload["hitCount"],"next":payload.get("nextCursorMark"),
                  "records":payload["resultList"]["result"]}
            write(path,meta)
        print(label,i,meta["hits"],len(meta["records"]),flush=True)
        if not meta["next"] or cursor==meta["next"] or len(meta["records"])<500 or meta["hits"]<=(i+1)*500:
            break
        cursor=meta["next"]

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root",type=Path)
    root=ap.parse_args().root
    (root/"frames").mkdir(exist_ok=True,parents=True)
    with ThreadPoolExecutor(max_workers=2) as workers:
        list(workers.map(lambda q:fetch(root,q),queries()))
