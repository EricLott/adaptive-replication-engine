"""Look for linked notices for screened DOIs in public bibliographic records."""
import argparse
from pathlib import Path
import json
import re
import time
from urllib.parse import urlencode
from corpus import get,read,write,API,now,digest


def evidence(url, extract):
    try:
        payload=get(url,2,22)
        return {"url":url,"retrieved":now(),"sha256":digest(payload),"status":"ok","links":extract(json.loads(payload))}
    except (OSError, ValueError, KeyError, IndexError) as err:
        return {"url":url,"retrieved":now(),"status":"unavailable","reason":str(err)[:150]}


def epmc(data):
    result=data["resultList"]["result"]
    if len(result)!=1:
        raise ValueError("Missing or ambiguous article")
    r=result[0]
    return {k:v for k,v in r.items() if any(x in k.lower() for x in ["correction","comment","version","errat","retract","notice","relatedarticle"])}


def crossref(data):
    m=data["message"]
    return {k:m[k] for k in ("update-to","updated-by","relation","update-policy","assertion") if k in m}


def run(root,pmcids):
    papers={p["pmcid"]:p for p in read(root/"cohort.json")["papers"]}
    report={}
    for pmc in pmcids:
        doi=papers[pmc]["doi"]
        if not re.fullmatch(r"10\.\d{4,9}/[A-Za-z0-9._;()/-]+",doi):
            raise ValueError("Unexpected DOI")
        url=API+"search?"+urlencode(dict(query='DOI:"'+doi+'"',format="json",resultType="core"))
        report[pmc]={"doi":doi,"EuropePMC":evidence(url, epmc),
            "Crossref":evidence("https://api.crossref.org/works/"+doi,crossref)}
        print(pmc,[(k,v["status"]) for k,v in report[pmc].items() if isinstance(v,dict)],flush=True)
        time.sleep(0.5)
    write(root/"related.json",report)

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root",type=Path)
    ap.add_argument("ids",nargs="+")
    a=ap.parse_args()
    run(a.root,a.ids)
