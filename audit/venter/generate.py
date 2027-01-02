"""Rebuild the NO2 input table and source excerpt from pinned public files.

No downloaded program runs here. Use --check to compare with the committed files.
"""
import argparse
import csv
from collections import defaultdict
from datetime import date
from decimal import Decimal
from hashlib import sha256
import io
import json
from pathlib import Path
from urllib.request import urlopen


OUTPUT = Path(__file__).resolve().parent
COMMIT = "35f5069042e5bc4c93df9091b4828f556d8f48ab"
REPO = "NINAnor/covid19-air-pollution"
SCRIPT = "SCR/Station_analysis.R"
DAILY = "DATA/Output/lm_models_result_daily.csv"
DATES = "DATA/COVID/lockdown_dates.csv"
WEIGHTS = "DATA/Health/pop_count_18_country.csv"
PINS = {
    SCRIPT: "0ab8f8434fdda1c80493517e7651b52276bf200896706381dfc59affe9a2c225",
    DAILY: "697f9162c75000c11bfcfac965490eb7090abf37b80a529d83b30d3962f416ca",
    DATES: "d2676937598a8402056047b0ea59247fedfab385ac0500839cebf0a072e6d9d9",
    WEIGHTS: "b1afb4112db260e0110ed115529d5870118bce307d5e5000904fdbb4c6a1784c",
    "LICENSE": "a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499",
}
RANGES = [(337, 348), (453, 462)]
LIVE_RANGES = [(337, 364), (453, 462)]
PUBLICATION = "https://doi.org/10.1073/pnas.2320514120"
QUOTE = (
    "During lockdown dates, ground-level NO₂ concentrations were, on average, "
    "60% (population-weighted mean with 95% CI: 48 to 72%) lower than those "
    "we would have expected"
)


def fetch(path, root):
    if root:
        raw = (root / path).read_bytes()
    else:
        url = f"https://raw.githubusercontent.com/{REPO}/{COMMIT}/{path}"
        with urlopen(url, timeout=45) as response:
            raw = response.read(5_000_000)
    if sha256(raw).hexdigest() != PINS[path]:
        raise ValueError(f"Unexpected bytes in {path}. Check source version and line endings.")
    return raw


def rows(data):
    return csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))


def aggregate(inputs):
    # The archive includes a saved lockdown calendar. Keep UTC calendar dates.
    dates = {r["countryCode"]: date.fromisoformat(r["date"][:10]) for r in rows(inputs[DATES])}
    weights = {r["adm0_a3"]: Decimal(r["pop18"]) for r in rows(inputs[WEIGHTS])}
    groups = defaultdict(dict)
    for r in rows(inputs[DAILY]):
        country = r["countryCode"]
        if r["predVar"] != "mean" or r["param"] != "no2" or country not in dates:
            continue
        day = date.fromisoformat(r["date"][:10])
        if day <= dates[country]:
            continue
        fields = ("observed", "predic", "predUpr", "predLwr", "fstat", "pval", "r2", "nObs")
        if any(r[f] in ("", "NA", "NaN") for f in fields):
            continue
        if day in groups[country]:
            raise ValueError(f"Unexpected duplicate {country} on {day}")
        groups[country][day] = (Decimal(r["observed"]), Decimal(r["predic"]))

    csv_lines = ["observed,predic,pop18"]
    countries = []
    for country, series in sorted(groups.items()):
        n = len(series)
        obs, pred = (sum(values) / n for values in zip(*series.values()))
        csv_lines.append(f"{obs:.16g},{pred:.16g},{weights[country]:.16g}")
        countries.append({"country": country, "calendarDate": str(dates[country]), "days": n})
    if len(groups) != 33 or sum(map(len, groups.values())) != 1892:
        raise ValueError("The selected country-days differ from the reviewed sample")
    return "\n".join(csv_lines) + "\n", countries


def build(root):
    inputs = {path: fetch(path, root) for path in PINS}
    source = inputs[SCRIPT].decode("utf-8-sig").splitlines()
    first = RANGES[0][0]
    excerpt = "\n".join(
        source[i-1] if any(lo <= i <= hi for lo, hi in RANGES) else ""
        for i in range(first, RANGES[-1][1] + 1)
    )
    table, countries = aggregate(inputs)
    case = {
        "paper": f"Venter et al., PNAS. Correction to p. 18986, first full paragraph ({PUBLICATION}). “{QUOTE}…”",
        "file": SCRIPT,
        "code": excerpt,
        "firstLine": first,
        "csv": table,
        "metric": "NO2 change (%)",
        "expected": -60,
        "tolerance": 0.5,
        "material": 1,
        "source": f"https://github.com/{REPO}/blob/{COMMIT}/{SCRIPT}",
    }
    hashes = {name: sha256(case[name].encode("utf-8")).hexdigest() for name in ("paper", "code", "csv")}
    provenance = {
        "article": "https://doi.org/10.1073/pnas.2006853117",
        "correction": PUBLICATION,
        "quoteLocation": "Correction to p. 18986, left column, first full paragraph",
        "repository": f"https://github.com/{REPO}",
        "revision": COMMIT,
        "repositoryLicense": "CC0-1.0",
        "sourceSha256": PINS,
        "caseFieldSha256": hashes,
        "rangesInclusive": RANGES,
        "inputStage": "Unrounded archived daily predictions and observations, grouped by country after saved lockdown dates.",
        "rowOrder": countries,
    }
    # Keep historical input bytes stable. The live excerpt includes the published
    # axis definition, including the original R label, and the methods context.
    live = {
        "paper": "\n\n".join([
            case["paper"],
            "Original Methods, Air Pollution Anomalies (summary). The authors trained "
            "country and pollutant models on pre-2020 weather and calendar data. They "
            "predicted concentrations for lockdown dates under the weather observed.",
            "Supplementary Figure S2 (summary). The lockdown difference is observed "
            "concentration minus the model prediction for the same period.",
            "Figure 3B, axis definition (transcribed). Relative change "
            "[(obs. − benchmark)/obs.*100] (%).",
        ]),
        "code": "\n".join(
            source[i-1] if any(lo <= i <= hi for lo, hi in LIVE_RANGES) else ""
            for i in range(first, LIVE_RANGES[-1][1] + 1)
        ),
        "rangesInclusive": LIVE_RANGES,
        "article": provenance["article"],
        "supplement": "https://pmc.ncbi.nlm.nih.gov/articles/instance/7430997/bin/pnas.2006853117.sapp.pdf",
    }
    return {"case.json": case, "provenance.json": provenance, "context.json": live}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive-root", type=Path, help="Local snapshot containing SCR and DATA")
    parser.add_argument("--check", action="store_true", help="Check existing bundle without writing")
    options = parser.parse_args()
    for name, obj in build(options.archive_root).items():
        target = OUTPUT / name
        data = (json.dumps(obj, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        if options.check:
            if target.read_bytes() != data:
                raise ValueError(f"{name} does not match the pinned sources")
        else:
            target.write_bytes(data)
        print(name, sha256(data).hexdigest())


if __name__ == "__main__":
    main()
