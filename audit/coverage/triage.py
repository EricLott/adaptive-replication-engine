#!/usr/bin/env python3
"""Deterministic coverage funnel sampler and static repository triager for Adaptive.

Mirrors audit/policy.mjs validation rules without executing any downloaded author code.
Event-window work: 2027-01-01/2027-01-02.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import io
import json
import math
import os
import random
import re
import shutil
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

COVERAGE_DIR = Path(__file__).resolve().parent
PROTOCOL_PATH = COVERAGE_DIR / "sampling_protocol.json"
SAMPLE_PATH = COVERAGE_DIR / "sample.json"
FUNNEL_PATH = COVERAGE_DIR / "funnel.json"
TMP_CACHE_DIR = Path(r"D:\golden-egg-cache\audit_coverage_tmp")

USER_AGENT = "AdaptiveCoverageAudit/1.0 (mailto:audit@example.org)"
MAX_ZIP_BYTES = 25 * 1024 * 1024  # 25 MB streaming cap

# --- Exact mirror of audit/policy.mjs (lines 6-107) ---

NUMBER_RE = re.compile(r"^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$")
FUNCTIONS = {"mean": 1, "weighted.mean": 2, "sum": 1, "abs": 1}
RESERVED = set(
    "NA NA_integer_ NA_real_ NA_complex_ NA_character_ NaN NULL Inf TRUE FALSE T F "
    "if else repeat while function for in next break result d cat stopifnot is.finite length sprintf".split()
)
VALID_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,39}$")
FILENAME_RE = re.compile(r"^[a-zA-Z0-9_][a-zA-Z0-9._ -]*\.[rR]$")
ASSIGN_RE = re.compile(r"^[ \t]*([A-Za-z][A-Za-z0-9_]*)[ \t]*<-[ \t]*(.+)$")
TOKEN_RE = re.compile(
    r"[ \t]+|weighted\.mean|[A-Za-z][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[-+*/(),]"
)
UNSAFE_CHAR_RE = re.compile(r"[\x00\u202a-\u202e\u2066-\u2069]")


class PolicyValidationError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def valid_name(name: str) -> bool:
    return bool(VALID_NAME_RE.match(name)) and name not in RESERVED and name not in FUNCTIONS


def parse_expression(expr: str, names: set[str]) -> list[str]:
    tokens: list[str] = []
    at = 0
    while at < len(expr):
        m = TOKEN_RE.match(expr, at)
        if not m:
            raise PolicyValidationError(
                "unsupported_token",
                "Use numeric columns, earlier assignments, arithmetic, mean, sum, weighted.mean or abs.",
            )
        tok = m.group(0)
        if tok.strip():
            tokens.append(tok)
        if len(tokens) > 200:
            raise PolicyValidationError("too_many_tokens", "Use at most 200 tokens per expression.")
        at = m.end()

    i = 0

    def expect(sym: str) -> None:
        nonlocal i
        if i >= len(tokens) or tokens[i] != sym:
            raise PolicyValidationError(
                "syntax_error",
                "Use numeric columns, earlier assignments, arithmetic, mean, sum, weighted.mean or abs.",
            )
        i += 1

    def term() -> None:
        nonlocal i
        if i >= len(tokens):
            raise PolicyValidationError("unexpected_eof", "Incomplete expression.")
        t = tokens[i]
        i += 1
        if t in ("+", "-"):
            term()
        elif t == "(":
            expression()
            expect(")")
        elif t in FUNCTIONS:
            expect("(")
            expression()
            if FUNCTIONS[t] == 2:
                expect(",")
                expression()
            expect(")")
        else:
            is_num = bool(NUMBER_RE.match(t)) and math.isfinite(float(t))
            if t not in names and not is_num:
                raise PolicyValidationError(
                    "unknown_identifier",
                    f"Identifier or call '{t}' is not in allowed columns/assignments/functions.",
                )

    def expression() -> None:
        nonlocal i
        term()
        while i < len(tokens) and tokens[i] in ("+", "-", "*", "/"):
            i += 1
            term()

    expression()
    if i != len(tokens):
        raise PolicyValidationError("trailing_tokens", "Unexpected trailing tokens in expression.")
    return tokens


def validate_csv(csv_text: str) -> list[str]:
    if not csv_text or not csv_text.strip():
        raise PolicyValidationError("csv_empty", "CSV is empty.")
    if len(csv_text.encode("utf-8", errors="replace")) > 102400:
        raise PolicyValidationError("csv_too_large", "CSV exceeds 102400 bytes.")
    if UNSAFE_CHAR_RE.search(csv_text):
        raise PolicyValidationError("csv_unsafe_chars", "CSV contains unsafe characters.")

    lines = csv_text.rstrip("\r\n").split("\n")
    lines = [ln[:-1] if ln.endswith("\r") else ln for ln in lines]
    if len(lines) < 2:
        raise PolicyValidationError("csv_no_rows", "CSV must have header and >= 1 data row.")
    cols = lines[0].split(",")
    if len(cols) > 64 or len(set(cols)) != len(cols) or not all(valid_name(c) for c in cols):
        raise PolicyValidationError(
            "csv_bad_columns",
            "Use up to 64 unique R column names with letters, digits and underscores.",
        )
    for row in lines[1:]:
        cells = row.split(",")
        if len(cells) != len(cols):
            raise PolicyValidationError("csv_ragged", "CSV rows must be rectangular.")
        for cell in cells:
            if not NUMBER_RE.match(cell):
                raise PolicyValidationError("csv_non_numeric", "CSV contains non-numeric or missing cells.")
            try:
                val = float(cell)
            except ValueError as exc:
                raise PolicyValidationError("csv_non_finite", "CSV contains non-finite value.") from exc
            if not math.isfinite(val):
                raise PolicyValidationError("csv_non_finite", "CSV contains non-finite value.")
    return cols


def validate_r_script_and_csv(r_filename: str, r_text: str, csv_text: str) -> dict[str, Any]:
    if not FILENAME_RE.match(Path(r_filename).name):
        raise PolicyValidationError("bad_r_filename", "Filename must match ^[a-zA-Z0-9_][a-zA-Z0-9._ -]*\\.[rR]$.")
    if not r_text or not r_text.strip():
        raise PolicyValidationError("r_empty", "R source is empty.")
    if len(r_text.encode("utf-8", errors="replace")) > 24576:
        raise PolicyValidationError("r_too_large", "R source exceeds 24576 bytes.")
    if UNSAFE_CHAR_RE.search(r_text):
        raise PolicyValidationError("r_unsafe_chars", "R source contains unsafe characters.")

    cols = validate_csv(csv_text)
    names = set(cols)
    unused: set[str] = set()
    steps: list[dict[str, Any]] = []

    raw_lines = r_text.split("\n")
    for idx, raw_line in enumerate(raw_lines):
        source = raw_line[:-1] if raw_line.endswith("\r") else raw_line
        if not source.strip() or source.lstrip().startswith("#"):
            continue
        if len(steps) == 8:
            raise PolicyValidationError("too_many_steps", "Use at most eight assignments, including result.")
        if len(source) > 2000:
            raise PolicyValidationError("line_too_long", "Use at most 2,000 characters per assignment.")
        if steps and steps[-1]["name"] == "result":
            raise PolicyValidationError("after_result", "The last assignment must set result.")
        m = ASSIGN_RE.match(source)
        if not m:
            raise PolicyValidationError(
                "not_simple_assignment",
                "Put each assignment on its own line using <-. Comments need a separate line.",
            )
        name, expr = m.group(1), m.group(2)
        if (name != "result" and not valid_name(name)) or name in names:
            raise PolicyValidationError(
                "bad_target_name",
                "Use a new, nonreserved name for each assignment. Do not overwrite columns.",
            )
        tokens = parse_expression(expr, names)
        for tok in tokens:
            unused.discard(tok)
        if name != "result":
            unused.add(name)
        names.add(name)
        steps.append({"index": idx, "name": name, "tokens": tokens})

    if not steps or steps[-1]["name"] != "result":
        raise PolicyValidationError("missing_result", "End with an assignment such as result <- mean(x).")
    if unused:
        raise PolicyValidationError("unused_intermediate", "Every intermediate assignment must contribute to result.")
    return {"columns": len(cols), "steps": len(steps)}


# --- Statistics helpers (exact Clopper-Pearson & Wilson 95% CIs) ---


def wilson_ci(k: int, n: int, z: float = 1.959963984540054) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)) / denom
    return (max(0.0, center - half), min(1.0, center + half))


def _binom_tail_upper(k: int, n: int, p: float) -> float:
    # P(X <= k) for X ~ Binomial(n, p)
    if p <= 0.0:
        return 1.0
    if p >= 1.0:
        return 1.0 if k >= n else 0.0
    total = 0.0
    for j in range(0, k + 1):
        total += math.comb(n, j) * (p**j) * ((1.0 - p) ** (n - j))
    return total


def _binom_tail_lower(k: int, n: int, p: float) -> float:
    # P(X >= k) for X ~ Binomial(n, p)
    if p <= 0.0:
        return 1.0 if k == 0 else 0.0
    if p >= 1.0:
        return 1.0
    total = 0.0
    for j in range(k, n + 1):
        total += math.comb(n, j) * (p**j) * ((1.0 - p) ** (n - j))
    return total


def clopper_pearson_ci(k: int, n: int, alpha: float = 0.05) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    if k == 0:
        lo = 0.0
    else:
        a, b = 0.0, k / n
        for _ in range(60):
            mid = 0.5 * (a + b)
            if _binom_tail_lower(k, n, mid) < alpha / 2.0:
                a = mid
            else:
                b = mid
        lo = 0.5 * (a + b)

    if k == n:
        hi = 1.0
    else:
        a, b = k / n, 1.0
        for _ in range(60):
            mid = 0.5 * (a + b)
            if _binom_tail_upper(k, n, mid) < alpha / 2.0:
                b = mid
            else:
                a = mid
        hi = 0.5 * (a + b)
    return (lo, hi)


def rate_summary(k: int, n: int) -> dict[str, Any]:
    w_lo, w_hi = wilson_ci(k, n)
    cp_lo, cp_hi = clopper_pearson_ci(k, n)
    pct = round(100.0 * k / n, 2) if n else 0.0
    return {
        "count": k,
        "n": n,
        "percent": pct,
        "wilson_95ci_pct": [round(100.0 * w_lo, 2), round(100.0 * w_hi, 2)],
        "clopper_pearson_95ci_pct": [round(100.0 * cp_lo, 2), round(100.0 * cp_hi, 2)],
    }


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


# --- HTTP helpers ---


def http_get(url: str, timeout: int = 20, max_bytes: int | None = None, retries: int = 2) -> tuple[int, bytes, str]:
    last_err = ""
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                cl = resp.headers.get("Content-Length")
                if max_bytes and cl and cl.isdigit() and int(cl) > max_bytes:
                    return (status, b"", f"content_length_exceeds_{max_bytes}")
                if max_bytes is None:
                    return (status, resp.read(), "")
                buf = io.BytesIO()
                total = 0
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_bytes:
                        return (status, b"", f"stream_exceeds_{max_bytes}")
                    buf.write(chunk)
                return (status, buf.getvalue(), "")
        except urllib.error.HTTPError as e:
            last_err = f"http_{e.code}"
            if e.code in (429, 500, 502, 503, 504) and attempt < retries:
                time.sleep(1.5 * (attempt + 1))
                continue
            return (e.code, b"", last_err)
        except Exception as e:
            last_err = f"net_error:{type(e).__name__}"
            if attempt < retries:
                time.sleep(1.0 * (attempt + 1))
                continue
            return (0, b"", last_err)
    return (0, b"", last_err)


# --- Step 2: Sampling ---


def run_sampling() -> None:
    protocol = json.loads(PROTOCOL_PATH.read_text(encoding="utf-8"))
    seed = int(protocol["seed"])
    per_stratum = int(protocol["per_stratum_target"])
    page_size = int(protocol["page_size"])
    base_filter = protocol["base_filter"]
    api = protocol["source_api"]

    rng = random.Random(seed)
    seen_pmcids: set[str] = set()
    seen_dois: set[str] = set()
    strata_stats: dict[str, Any] = {}
    records: list[dict[str, Any]] = []
    idx_counter = 1

    for st in protocol["strata"]:
        q = f"{base_filter} AND {st['query_clause']}"
        url = (
            f"{api}?query={urllib.parse.quote(q)}&format=json&pageSize={page_size}&resultType=core"
        )
        status, raw, err = http_get(url, timeout=25)
        if status != 200 or not raw:
            raise RuntimeError(f"Europe PMC query failed for stratum {st['id']}: status={status} err={err}")
        payload = json.loads(raw.decode("utf-8"))
        hit_count = int(payload.get("hitCount", 0))
        raw_results = payload.get("resultList", {}).get("result", [])

        pool: list[dict[str, Any]] = []
        for item in raw_results:
            pmcid = (item.get("pmcid") or "").strip()
            doi = (item.get("doi") or "").strip().lower()
            if not pmcid or not doi:
                continue
            if pmcid in seen_pmcids or doi in seen_dois:
                continue
            pool.append(item)

        pool.sort(key=lambda r: (r["pmcid"], r["doi"].lower()))
        if len(pool) < per_stratum:
            raise RuntimeError(f"Stratum {st['id']} has only {len(pool)} unique records (< {per_stratum}).")

        chosen = rng.sample(pool, per_stratum)
        for item in chosen:
            pmcid = item["pmcid"].strip()
            doi = item["doi"].strip().lower()
            seen_pmcids.add(pmcid)
            seen_dois.add(doi)
            records.append(
                {
                    "sample_id": f"P{idx_counter:03d}",
                    "stratum_id": st["id"],
                    "stratum_label": st["label"],
                    "pmcid": pmcid,
                    "doi": doi,
                    "pub_year": item.get("pubYear"),
                    "paper_license": (item.get("license") or "unspecified").lower(),
                }
            )
            idx_counter += 1

        strata_stats[st["id"]] = {
            "label": st["label"],
            "epmc_total_hits": hit_count,
            "fetched_candidates": len(raw_results),
            "eligible_deduped_pool": len(pool),
            "sampled": per_stratum,
        }

    sample_obj = {
        "event_window_work": protocol["event_window_work"],
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "protocol_sha256": sha256_file(PROTOCOL_PATH),
        "seed": seed,
        "total_sampled": len(records),
        "strata_summary": strata_stats,
        "records": records,
    }
    SAMPLE_PATH.write_text(json.dumps(sample_obj, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {SAMPLE_PATH} ({len(records)} records), sha256={sha256_file(SAMPLE_PATH)}")


# --- Step 3: Repository Extraction & Static Inspection ---

GH_RE = re.compile(r"https?://(?:www\.)?github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)", re.I)
ZENODO_RE = re.compile(r"https?://(?:www\.)?zenodo\.org/(?:records?|deposit)/(\d+)", re.I)
OSF_RE = re.compile(r"https?://(?:www\.)?osf\.io/([a-z0-9]{5,})(?:/|\b)", re.I)

GH_SKIP_OWNERS = {"features", "topics", "explore", "settings", "marketplace", "orgs", "about", "site", "sponsors"}
OSF_SKIP_IDS = {"preprints", "registries", "institutions", "meetings", "collections", "search", "explore"}

CODE_EXTS = {
    ".r": "R",
    ".rmd": "R",
    ".qmd": "R",
    ".py": "Python",
    ".ipynb": "Python",
    ".m": "MATLAB/Octave",
    ".do": "Stata",
    ".ado": "Stata",
    ".sas": "SAS",
    ".jl": "Julia",
    ".sh": "Shell",
    ".bash": "Shell",
    ".pl": "Perl",
    ".cpp": "C/C++",
    ".c": "C/C++",
    ".h": "C/C++",
    ".java": "Java",
    ".js": "JavaScript",
    ".ts": "TypeScript",
    ".stan": "Stan",
    ".nf": "Nextflow",
    ".smk": "Snakemake",
}

DATA_EXTS = {
    ".csv",
    ".tsv",
    ".txt",
    ".dat",
    ".rds",
    ".rdata",
    ".rda",
    ".xlsx",
    ".xls",
    ".parquet",
    ".feather",
    ".json",
    ".jsonl",
    ".mat",
    ".sav",
    ".dta",
    ".sas7bdat",
    ".h5",
    ".hdf5",
    ".nc",
    ".tif",
    ".tiff",
    ".fastq",
    ".fasta",
    ".vcf",
    ".bed",
    ".bam",
    ".zip",
    ".gz",
    ".tar",
}

R_PKG_RE = re.compile(r"(?:library|require)\(\s*['\"]?([A-Za-z0-9_.]+)['\"]?\s*[,)]|([A-Za-z0-9_.]+)::[A-Za-z0-9_.]+")


def extract_repo_links(xml_text: str) -> list[dict[str, str]]:
    links: list[dict[str, str]] = []
    seen: set[str] = set()

    for m in GH_RE.finditer(xml_text):
        owner, repo = m.group(1), m.group(2)
        if owner.lower() in GH_SKIP_OWNERS:
            continue
        repo = repo.rstrip(".,;:)]}>\"'")
        if repo.endswith(".git"):
            repo = repo[:-4]
        if not repo or repo in ("issues", "pulls", "blob", "tree", "wiki"):
            continue
        key = f"github:{owner}/{repo}".lower()
        if key not in seen:
            seen.add(key)
            links.append({"host": "github", "owner": owner, "repo": repo, "url": f"https://github.com/{owner}/{repo}"})

    for m in ZENODO_RE.finditer(xml_text):
        rec_id = m.group(1)
        key = f"zenodo:{rec_id}"
        if key not in seen:
            seen.add(key)
            links.append({"host": "zenodo", "id": rec_id, "url": f"https://zenodo.org/records/{rec_id}"})

    for m in OSF_RE.finditer(xml_text):
        node_id = m.group(1).lower()
        if node_id in OSF_SKIP_IDS:
            continue
        key = f"osf:{node_id}"
        if key not in seen:
            seen.add(key)
            links.append({"host": "osf", "id": node_id, "url": f"https://osf.io/{node_id}/"})

    return links


def classify_license_text(text: str) -> str:
    low = text.lower()
    if "cc0" in low or "creative commons zero" in low or "public domain" in low:
        return "cc0"
    if "cc-by" in low or "creative commons attribution" in low:
        return "cc_by"
    if "mit license" in low or "permission is hereby granted, free of charge" in low:
        return "mit"
    if "apache license" in low:
        return "apache_2"
    if "bsd " in low or "redistribution and use in source and binary forms" in low:
        return "bsd"
    if "gnu general public license" in low or "gpl" in low:
        return "gpl_copyleft"
    if "agpl" in low:
        return "agpl_copyleft"
    return "other_license_file"


def redistribution_bucket(paper_lic: str, repo_lic: str) -> str:
    if repo_lic in ("cc0", "cc_by", "mit", "apache_2", "bsd"):
        return "permissive_osi_or_cc"
    if repo_lic in ("gpl_copyleft", "agpl_copyleft"):
        return "copyleft"
    if repo_lic == "other_license_file":
        return "custom_license"
    if paper_lic in ("cc by", "cc0", "cc by-nc", "cc by-sa"):
        return f"repo_unspecified_paper_{paper_lic.replace(' ', '_')}"
    return "unspecified"


def inspect_zip_bytes(zip_bytes: bytes) -> dict[str, Any]:
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        infos = [zi for zi in zf.infolist() if not zi.is_dir()]
        langs: Counter[str] = Counter()
        data_exts: Counter[str] = Counter()
        r_files: list[tuple[str, int, bytes]] = []
        csv_files: list[tuple[str, int, bytes]] = []
        repo_license = "unspecified"

        for zi in infos:
            parts = zi.filename.split("/", 1)
            rel = parts[1] if len(parts) > 1 else zi.filename
            name_low = Path(rel).name.lower()
            ext = Path(rel).suffix.lower()

            if name_low.startswith(("license", "copying")) and repo_license == "unspecified":
                if zi.file_size <= 65536:
                    try:
                        repo_license = classify_license_text(zf.read(zi).decode("utf-8", errors="ignore"))
                    except Exception:
                        pass

            if ext in CODE_EXTS:
                langs[CODE_EXTS[ext]] += 1
            if ext in DATA_EXTS:
                data_exts[ext] += 1

            if ext == ".r" and zi.file_size <= 250_000:
                r_files.append((rel, zi.file_size, zf.read(zi)))
            elif ext == ".csv" and zi.file_size <= 250_000:
                csv_files.append((rel, zi.file_size, zf.read(zi)))

        r_packages: Counter[str] = Counter()
        for _, _, r_bytes in r_files:
            r_text = r_bytes.decode("utf-8", errors="replace")
            for m in R_PKG_RE.finditer(r_text):
                pkg = m.group(1) or m.group(2)
                if pkg and pkg not in ("base", "stats", "utils", "graphics", "grDevices", "methods", "datasets"):
                    r_packages[pkg] += 1

        return {
            "file_count": len(infos),
            "languages": dict(langs),
            "data_formats": dict(data_exts),
            "r_packages": dict(r_packages),
            "r_files": r_files,
            "csv_files": csv_files,
            "repo_license": repo_license,
        }


def inspect_github_repo(link: dict[str, str]) -> dict[str, Any]:
    owner, repo = link["owner"], link["repo"]
    for branch in ("HEAD", "main", "master"):
        zip_url = f"https://codeload.github.com/{owner}/{repo}/zip/{branch}"
        status, data, err = http_get(zip_url, timeout=25, max_bytes=MAX_ZIP_BYTES)
        if status == 200 and data:
            try:
                parsed = inspect_zip_bytes(data)
                parsed["fetch_method"] = f"github_zip_{branch}"
                parsed["fetch_status"] = "ok"
                return parsed
            except zipfile.BadZipFile:
                return {"fetch_status": "bad_zip", "fetch_method": f"github_zip_{branch}"}
        if err and ("exceeds" in err):
            # Fallback to read-only GitHub HTML page
            h_status, h_data, h_err = http_get(link["url"], timeout=20, max_bytes=2_000_000)
            if h_status == 200 and h_data:
                html = h_data.decode("utf-8", errors="ignore")
                langs: Counter[str] = Counter()
                for lang_name, pat in [
                    ("Python", r"\bPython\b"),
                    ("R", r">\s*R\s*<"),
                    ("MATLAB/Octave", r"\bMATLAB\b"),
                    ("Jupyter Notebook", r"Jupyter Notebook"),
                    ("C/C++", r"\bC\+\+\b"),
                    ("Shell", r"\bShell\b"),
                ]:
                    if re.search(pat, html):
                        langs["Python" if lang_name == "Jupyter Notebook" else lang_name] += 1
                lic = "unspecified"
                if "MIT License" in html:
                    lic = "mit"
                elif "Apache-2.0" in html:
                    lic = "apache_2"
                elif "GPL-" in html:
                    lic = "gpl_copyleft"
                return {
                    "fetch_status": "ok_html_large_repo",
                    "fetch_method": "github_html_fallback",
                    "file_count": None,
                    "languages": dict(langs),
                    "data_formats": {"unknown_large_repo": 1},
                    "r_packages": {},
                    "r_files": [],
                    "csv_files": [],
                    "repo_license": lic,
                    "note": err,
                }
            return {"fetch_status": f"html_fallback_failed:{h_err or h_status}", "fetch_method": "github_html_fallback"}
        if status == 404:
            continue
        if status in (403, 429):
            return {"fetch_status": f"rate_limited_or_forbidden_{status}", "fetch_method": f"github_zip_{branch}"}
    return {"fetch_status": "not_found_404", "fetch_method": "github_zip"}


def inspect_zenodo_repo(link: dict[str, str]) -> dict[str, Any]:
    rec_id = link["id"]
    url = f"https://zenodo.org/api/records/{rec_id}"
    status, raw, err = http_get(url, timeout=20, max_bytes=2_000_000)
    if status != 200 or not raw:
        return {"fetch_status": f"zenodo_api_fail:{err or status}", "fetch_method": "zenodo_api"}
    rec = json.loads(raw.decode("utf-8"))
    lic_id = (rec.get("metadata", {}).get("license", {}).get("id") or "unspecified").lower()
    if "cc-by" in lic_id:
        repo_lic = "cc_by"
    elif "cc0" in lic_id:
        repo_lic = "cc0"
    elif "mit" in lic_id:
        repo_lic = "mit"
    elif "gpl" in lic_id:
        repo_lic = "gpl_copyleft"
    else:
        repo_lic = lic_id if lic_id != "unspecified" else "unspecified"

    langs: Counter[str] = Counter()
    data_exts: Counter[str] = Counter()
    files = rec.get("files", [])
    for f in files:
        key = f.get("key", "")
        ext = Path(key).suffix.lower()
        if ext in CODE_EXTS:
            langs[CODE_EXTS[ext]] += 1
        if ext in DATA_EXTS:
            data_exts[ext] += 1

    # If there's a small zip and no direct code files visible, inspect the zip
    if not langs:
        for f in files:
            key = f.get("key", "")
            size = int(f.get("size", 0) or 0)
            self_url = f.get("links", {}).get("self")
            if key.lower().endswith(".zip") and 0 < size <= MAX_ZIP_BYTES and self_url:
                zs, zdata, _ = http_get(self_url, timeout=25, max_bytes=MAX_ZIP_BYTES)
                if zs == 200 and zdata:
                    try:
                        parsed = inspect_zip_bytes(zdata)
                        parsed["fetch_status"] = "ok_zenodo_zip"
                        parsed["fetch_method"] = "zenodo_api_zip"
                        if parsed["repo_license"] == "unspecified":
                            parsed["repo_license"] = repo_lic
                        return parsed
                    except zipfile.BadZipFile:
                        pass
                break

    return {
        "fetch_status": "ok_zenodo_api",
        "fetch_method": "zenodo_api",
        "file_count": len(files),
        "languages": dict(langs),
        "data_formats": dict(data_exts),
        "r_packages": {},
        "r_files": [],
        "csv_files": [],
        "repo_license": repo_lic,
    }


def inspect_osf_repo(link: dict[str, str]) -> dict[str, Any]:
    node_id = link["id"]
    node_url = f"https://api.osf.io/v2/nodes/{node_id}/"
    s1, r1, e1 = http_get(node_url, timeout=20, max_bytes=1_000_000)
    if s1 != 200 or not r1:
        return {"fetch_status": f"osf_api_fail:{e1 or s1}", "fetch_method": "osf_api"}
    node_data = json.loads(r1.decode("utf-8"))
    lic_rel = node_data.get("data", {}).get("relationships", {}).get("license", {}).get("data") or {}
    lic_id = (lic_rel.get("id") or "unspecified").lower()
    repo_lic = "cc_by" if "cc-by" in lic_id else ("cc0" if "cc0" in lic_id else "unspecified")

    files_url = f"https://api.osf.io/v2/nodes/{node_id}/files/osfstorage/"
    s2, r2, e2 = http_get(files_url, timeout=20, max_bytes=1_000_000)
    if s2 != 200 or not r2:
        return {"fetch_status": f"osf_files_fail:{e2 or s2}", "fetch_method": "osf_api", "repo_license": repo_lic}
    fdata = json.loads(r2.decode("utf-8")).get("data", [])
    langs: Counter[str] = Counter()
    data_exts: Counter[str] = Counter()
    for item in fdata:
        name = item.get("attributes", {}).get("name", "")
        ext = Path(name).suffix.lower()
        if ext in CODE_EXTS:
            langs[CODE_EXTS[ext]] += 1
        if ext in DATA_EXTS:
            data_exts[ext] += 1
    return {
        "fetch_status": "ok_osf_api",
        "fetch_method": "osf_api",
        "file_count": len(fdata),
        "languages": dict(langs),
        "data_formats": dict(data_exts),
        "r_packages": {},
        "r_files": [],
        "csv_files": [],
        "repo_license": repo_lic,
    }


def inspect_repo(link: dict[str, str]) -> dict[str, Any]:
    if link["host"] == "github":
        return inspect_github_repo(link)
    if link["host"] == "zenodo":
        return inspect_zenodo_repo(link)
    if link["host"] == "osf":
        return inspect_osf_repo(link)
    return {"fetch_status": "unsupported_host", "fetch_method": "none"}


def classify_repo_result(paper_rec: dict[str, Any], repo_info: dict[str, Any] | None, links: list[dict[str, str]]) -> dict[str, Any]:
    base = {
        "sample_id": paper_rec["sample_id"],
        "stratum_id": paper_rec["stratum_id"],
        "pmcid": paper_rec["pmcid"],
        "doi": paper_rec["doi"],
        "pub_year": paper_rec["pub_year"],
        "paper_license": paper_rec["paper_license"],
        "candidate_repo_urls": [l["url"] for l in links],
    }

    if not links:
        return {
            **base,
            "bucket": "A",
            "bucket_label": "A_no_public_code_or_data",
            "reason_code": "no_repo_link_in_xml",
            "repo_license": "unavailable",
            "redistribution_status": "unavailable",
            "fetch_status": "no_link",
            "languages": {},
            "r_packages": {},
            "data_formats": {},
            "has_runnable_code": False,
        }

    assert repo_info is not None
    fstatus = repo_info.get("fetch_status", "unknown")
    if not fstatus.startswith("ok"):
        return {
            **base,
            "bucket": "A",
            "bucket_label": "A_no_public_code_or_data",
            "reason_code": f"repo_unreachable:{fstatus}",
            "repo_license": "unavailable",
            "redistribution_status": "unavailable",
            "fetch_status": fstatus,
            "languages": {},
            "r_packages": {},
            "data_formats": {},
            "has_runnable_code": False,
        }

    langs: dict[str, int] = repo_info.get("languages", {})
    data_formats: dict[str, int] = repo_info.get("data_formats", {})
    r_packages: dict[str, int] = repo_info.get("r_packages", {})
    repo_lic = repo_info.get("repo_license", "unspecified")
    redist = redistribution_bucket(paper_rec["paper_license"], repo_lic)

    if not langs:
        return {
            **base,
            "bucket": "A",
            "bucket_label": "A_no_public_code_or_data",
            "reason_code": "no_code_files_in_repo",
            "repo_license": repo_lic,
            "redistribution_status": redist,
            "fetch_status": fstatus,
            "languages": langs,
            "r_packages": r_packages,
            "data_formats": data_formats,
            "has_runnable_code": False,
        }

    if not data_formats:
        return {
            **base,
            "bucket": "A",
            "bucket_label": "A_no_public_code_or_data",
            "reason_code": "code_only_no_data_files",
            "repo_license": repo_lic,
            "redistribution_status": redist,
            "fetch_status": fstatus,
            "languages": langs,
            "r_packages": r_packages,
            "data_formats": data_formats,
            "has_runnable_code": False,
        }

    # Has both code and data files -> "runnable code" in the broad sense (X%)
    non_r_langs = [k for k in langs if k != "R"]
    if "R" not in langs:
        return {
            **base,
            "bucket": "B",
            "bucket_label": "B_unsupported_language_or_package",
            "reason_code": f"unsupported_language:{'+'.join(sorted(non_r_langs))}",
            "repo_license": repo_lic,
            "redistribution_status": redist,
            "fetch_status": fstatus,
            "languages": langs,
            "r_packages": r_packages,
            "data_formats": data_formats,
            "has_runnable_code": True,
        }

    if non_r_langs:
        return {
            **base,
            "bucket": "B",
            "bucket_label": "B_unsupported_language_or_package",
            "reason_code": f"mixed_with_unsupported_language:{'+'.join(sorted(non_r_langs))}",
            "repo_license": repo_lic,
            "redistribution_status": redist,
            "fetch_status": fstatus,
            "languages": langs,
            "r_packages": r_packages,
            "data_formats": data_formats,
            "has_runnable_code": True,
        }

    if r_packages:
        return {
            **base,
            "bucket": "B",
            "bucket_label": "B_unsupported_language_or_package",
            "reason_code": "r_requires_external_packages",
            "repo_license": repo_lic,
            "redistribution_status": redist,
            "fetch_status": fstatus,
            "languages": langs,
            "r_packages": r_packages,
            "data_formats": data_formats,
            "has_runnable_code": True,
        }

    # R-only with no detected external packages
    r_files = repo_info.get("r_files", [])
    csv_files = repo_info.get("csv_files", [])
    if not csv_files:
        return {
            **base,
            "bucket": "B",
            "bucket_label": "B_unsupported_language_or_package",
            "reason_code": "r_without_csv_data",
            "repo_license": repo_lic,
            "redistribution_status": redist,
            "fetch_status": fstatus,
            "languages": langs,
            "r_packages": r_packages,
            "data_formats": data_formats,
            "has_runnable_code": True,
        }

    # Check every (R, CSV) pair against exact policy.mjs rules
    failure_reasons: list[str] = []
    for r_name, _, r_bytes in r_files:
        r_text = r_bytes.decode("utf-8", errors="replace")
        for csv_name, _, csv_bytes in csv_files:
            csv_text = csv_bytes.decode("utf-8", errors="replace")
            try:
                meta = validate_r_script_and_csv(r_name, r_text, csv_text)
                return {
                    **base,
                    "bucket": "D",
                    "bucket_label": "D_supported_runnable_today",
                    "reason_code": "passes_policy_mjs",
                    "matched_r_file": r_name,
                    "matched_csv_file": csv_name,
                    "matched_meta": meta,
                    "repo_license": repo_lic,
                    "redistribution_status": redist,
                    "fetch_status": fstatus,
                    "languages": langs,
                    "r_packages": r_packages,
                    "data_formats": data_formats,
                    "has_runnable_code": True,
                }
            except PolicyValidationError as e:
                if e.code not in failure_reasons:
                    failure_reasons.append(e.code)

    return {
        **base,
        "bucket": "C",
        "bucket_label": "C_supported_language_not_single_expression",
        "reason_code": f"base_r_csv_fails_policy:{','.join(failure_reasons[:4]) or 'size_or_syntax'}",
        "policy_failures": failure_reasons,
        "repo_license": repo_lic,
        "redistribution_status": redist,
        "fetch_status": fstatus,
        "languages": langs,
        "r_packages": r_packages,
        "data_formats": data_formats,
        "has_runnable_code": True,
    }


def triage_one_paper(rec: dict[str, Any]) -> dict[str, Any]:
    xml_url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/{rec['pmcid']}/fullTextXML"
    status, raw_xml, err = http_get(xml_url, timeout=25, max_bytes=15_000_000)
    if status != 200 or not raw_xml:
        return {
            "sample_id": rec["sample_id"],
            "stratum_id": rec["stratum_id"],
            "pmcid": rec["pmcid"],
            "doi": rec["doi"],
            "pub_year": rec["pub_year"],
            "paper_license": rec["paper_license"],
            "candidate_repo_urls": [],
            "bucket": "A",
            "bucket_label": "A_no_public_code_or_data",
            "reason_code": f"fulltext_xml_unavailable:{err or status}",
            "repo_license": "unavailable",
            "redistribution_status": "unavailable",
            "fetch_status": f"xml_{err or status}",
            "languages": {},
            "r_packages": {},
            "data_formats": {},
            "has_runnable_code": False,
        }

    xml_text = raw_xml.decode("utf-8", errors="ignore")
    links = extract_repo_links(xml_text)
    if not links:
        return classify_repo_result(rec, None, [])

    chosen_info = None
    for link in links[:3]:
        info = inspect_repo(link)
        chosen_info = info
        if info.get("fetch_status", "").startswith("ok"):
            break

    return classify_repo_result(rec, chosen_info, links)


def run_triage() -> None:
    sample_obj = json.loads(SAMPLE_PATH.read_text(encoding="utf-8"))
    records = sample_obj["records"]

    TMP_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    results: list[dict[str, Any]] = []
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            futs = [pool.submit(triage_one_paper, rec) for rec in records]
            for fut in concurrent.futures.as_completed(futs):
                results.append(fut.result())
    finally:
        shutil.rmtree(TMP_CACHE_DIR, ignore_errors=True)

    results.sort(key=lambda r: r["sample_id"])
    n = len(results)
    bucket_counts = Counter(r["bucket"] for r in results)
    runnable_count = sum(1 for r in results if r["has_runnable_code"])
    bucket_d_count = bucket_counts["D"]

    lang_papers: Counter[str] = Counter()
    r_pkg_papers: Counter[str] = Counter()
    data_fmt_papers: Counter[str] = Counter()
    reason_counts: Counter[str] = Counter()
    redist_counts: Counter[str] = Counter()
    for r in results:
        reason_counts[r["reason_code"]] += 1
        redist_counts[r["redistribution_status"]] += 1
        for k in r["languages"]:
            lang_papers[k] += 1
        for k in r["r_packages"]:
            r_pkg_papers[k] += 1
        for k in r["data_formats"]:
            data_fmt_papers[k] += 1

    strata_breakdown: dict[str, Any] = {}
    for st_id in sample_obj["strata_summary"]:
        sub = [r for r in results if r["stratum_id"] == st_id]
        sn = len(sub)
        strata_breakdown[st_id] = {
            "n": sn,
            "A": rate_summary(sum(1 for r in sub if r["bucket"] == "A"), sn),
            "B": rate_summary(sum(1 for r in sub if r["bucket"] == "B"), sn),
            "C": rate_summary(sum(1 for r in sub if r["bucket"] == "C"), sn),
            "D": rate_summary(sum(1 for r in sub if r["bucket"] == "D"), sn),
        }

    # Counterfactual extension lift on this exact N=100 sample
    b_python_only_or_mixed = sum(
        1 for r in results if r["bucket"] == "B" and "Python" in r["languages"]
    )
    b_r_packages = sum(
        1 for r in results if r["bucket"] == "B" and r["reason_code"] == "r_requires_external_packages"
    )
    c_count = bucket_counts["C"]

    gemini_run = {
        "executed": False,
        "reason": (
            "No Bucket D papers found (0/100); 0 Gemini API calls made."
            if bucket_d_count == 0
            else f"Pending user budget approval for {bucket_d_count} Bucket D papers."
        ),
        "calls_attempted": 0,
        "flags": 0,
        "abstentions": 0,
        "rejected_proposals": 0,
        "reviewable_proposals": 0,
        "http_errors": 0,
        "total_tokens": 0,
        "estimated_cost_usd": 0.0,
    }

    funnel = {
        "event_window_work": sample_obj["event_window_work"],
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "protocol_sha256": sample_obj["protocol_sha256"],
        "sample_sha256": sha256_file(SAMPLE_PATH),
        "seed": sample_obj["seed"],
        "n_sampled": n,
        "buckets": {
            "A": {"label": "No public code or data", **rate_summary(bucket_counts["A"], n)},
            "B": {"label": "Code in an unsupported language or package", **rate_summary(bucket_counts["B"], n)},
            "C": {
                "label": "Supported language but not reducible to a single supported expression",
                **rate_summary(bucket_counts["C"], n),
            },
            "D": {
                "label": "Supported: single expression on a numeric CSV (runnable today)",
                **rate_summary(bucket_counts["D"], n),
            },
        },
        "headline_rates": {
            "X_runnable_code_and_data": rate_summary(runnable_count, n),
            "Y_fit_current_engine_bucket_D": rate_summary(bucket_d_count, n),
            "Z_reviewable_proposal": rate_summary(0, n),
        },
        "headline_sentence": (
            f"Of {n} sampled public papers, {rate_summary(runnable_count, n)['percent']}% had runnable code, "
            f"{rate_summary(bucket_d_count, n)['percent']}% fit the current engine, "
            f"0% produced a reviewable proposal."
        ),
        "strata_breakdown": strata_breakdown,
        "histograms": {
            "reason_codes": dict(reason_counts.most_common()),
            "languages_in_repos": dict(lang_papers.most_common()),
            "r_packages_detected": dict(r_pkg_papers.most_common(25)),
            "data_formats_detected": dict(data_fmt_papers.most_common(25)),
            "redistribution_status": dict(redist_counts.most_common()),
        },
        "extension_counterfactuals": {
            "largest_unsupported_bucket": "B" if bucket_counts["B"] >= bucket_counts["C"] else "C",
            "bucket_B_with_python": b_python_only_or_mixed,
            "bucket_B_r_with_packages": b_r_packages,
            "bucket_C_multi_step_base_r": c_count,
        },
        "gemini_reviewer_stage": gemini_run,
        "records": results,
    }
    FUNNEL_PATH.write_text(json.dumps(funnel, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {FUNNEL_PATH}: {funnel['headline_sentence']}")
    print("Buckets:", {k: funnel["buckets"][k]["count"] for k in ("A", "B", "C", "D")})


def main() -> None:
    parser = argparse.ArgumentParser(description="Adaptive coverage funnel sampler & deterministic triager.")
    parser.add_argument("--sample", action="store_true", help="Draw and freeze stratified N=100 sample.")
    parser.add_argument("--triage", action="store_true", help="Run deterministic static triage on sample.json.")
    args = parser.parse_args()
    if args.sample:
        run_sampling()
    if args.triage:
        run_triage()
    if not args.sample and not args.triage:
        parser.print_help()


if __name__ == "__main__":
    main()
