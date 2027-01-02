# Adaptive Coverage Funnel Summary (Event-Window Work: Jan 1–2, 2027)

> **Event-window documentation:** Conducted January 1–2, 2027 strictly inside `audit/coverage/` with zero modifications to application code and zero paid Gemini API calls (`$0.00` spent). No paper or author is named or accused of an error; all outputs are deterministic internal triage labels (`A`–`D`).

## Headline Result

> **"Of 100 sampled public papers, 34.0% had runnable code, 0.0% fit the current engine, 0% produced a reviewable proposal."**

- **Runnable code + data (`X` = Bucket B + C + D):** `34 / 100` (`34.0%`, 95% Wilson CI `[25.46%, 43.72%]`, exact Clopper-Pearson `[24.82%, 44.15%]`)
- **Fits current engine (`Y` = Bucket D):** `0 / 100` (`0.0%`, 95% Wilson CI `[0.00%, 3.70%]`, Clopper-Pearson `[0.00%, 3.62%]`)
- **Reviewable Gemini proposal (`Z`):** `0 / 100` (`0.0%`, 95% Wilson CI `[0.00%, 3.70%]`; `0` API calls made because `|Bucket D| = 0`)

---

## 1. Stratified Sample & Protocol

- **Source & Filter:** Europe PMC Open Access (`OPEN_ACCESS:y AND ("github.com" OR "osf.io" OR "zenodo.org") AND PUB_YEAR:[2020 TO 2025]`), `pageSize = 150` per stratum, deduplicated in fixed stratum order before sampling.
- **Seed & Protocol:** `seed = 20270101`, `20` papers per stratum (`N = 100`), frozen in [sampling_protocol.json](sampling_protocol.json) (`sha256: b6d3a72f...`) and [sample.json](sample.json) (`sha256: 5fc49a08...`) prior to inspection.
- **Static Inspection & Failure Reporting:** `45/100` GitHub zips (`<= 25 MB`), `17/100` GitHub HTML fallbacks (`> 25 MB` zip cap), `13/100` OSF API, `5/100` Zenodo API/zip; `11/100` had no extractable repo URL in full-text XML; `9/100` repos were unreachable (`6` OSF HTTP 404, `2` OSF HTTP 401, `1` GitHub HTTP 404).

---

## 2. Coverage Funnel Breakdown (`N = 100`)

| Bucket | Definition | Count | % | 95% Wilson CI | 95% Clopper-Pearson CI |
|---|---|---:|---:|---:|---:|
| **A** | No public code or data (`no_code_files`: 30, `code_only`: 16, `no_link`: 11, `404/401`: 9) | 66 | 66.0% | [56.28%, 74.54%] | [55.85%, 75.18%] |
| **B** | Code in an unsupported language or package (`Python`/`MATLAB`/`Stata`/mixed: 23, `R` + pkgs: 9, `R` non-CSV: 2) | 34 | 34.0% | [25.46%, 43.72%] | [24.82%, 44.15%] |
| **C** | Base-R + CSV, but not reducible to a single supported expression | 0 | 0.0% | [0.00%, 3.70%] | [0.00%, 3.62%] |
| **D** | Supported: single expression on numeric CSV (runnable today per `audit/policy.mjs`) | 0 | 0.0% | [0.00%, 3.70%] | [0.00%, 3.62%] |

**Strata (`n = 20` each, `B` count = runnable code+data):** Genomics/Bioinformatics/ML `10/20 (50%)`, Biomedical/Clinical `9/20 (45%)`, Climate/Ecology `9/20 (45%)`, Psychology/Neuroscience `3/20 (15%)`, Economics/Policy `3/20 (15%)`.

**Redistribution & Licenses:** `33` repo-unspecified on CC-BY papers, `24` permissive OSI/CC (`MIT`/`Apache-2.0`/`BSD`/`CC0`/`CC-BY`), `20` unavailable, `15` unspecified, `5` GPL copyleft, `2` CC-BY-NC, `1` custom.

---

## 3. Extension Plan for Bucket B (Largest Unsupported Bucket: `34%`)

In this sample, **Bucket B (`34/100`)** accounts for **100%** of papers with both code and data. Every R repo in the sample used external CRAN/Bioconductor packages (`ggplot2` 11, `dplyr` 8, `data.table` 5, `tidyverse` 5, `lme4` 3, `haven` 3) or non-CSV inputs, and `Python` appeared in `27` repos overall (`16` in Bucket B).

| Extension Milestone | Scope & Sandbox Architecture | Est. Engineering Cost | Measured Sample Lift (`N = 100`) |
|---|---|---:|---|
| **1. Pinned R + CRAN/Stats Container** | Offline Docker/Bubblewrap image with `tidyverse`, `data.table`, `lme4`, `haven`, `readxl`, `.rds`/`.rda` readers, and multi-line scalar/table extractors | 2–3 eng-weeks | `+11/100` (`0% → 11%` if all R-with-data papers fit; `+9` pkg + `+2` non-CSV) |
| **2. Pinned Python Scientific Container** | Isolated `python3` sandbox (`numpy`, `pandas`, `scipy`, `statsmodels`, `scikit-learn`) with AST diff guard + memory/CPU limits | 3–4 eng-weeks | `+16/100` (`→ 27%` combined with Milestone 1) |
| **3. Multi-language (`MATLAB`/`Stata`/`C++`)** | Octave / Stata-compatible or container adapters + multi-file orchestration | 6+ eng-weeks | `+7/100` (`→ 34%`, full Bucket B ceiling) |

---

## 4. Claims the Data Does NOT Support

1. **"Adaptive triages every public paper it is given."** False: `0/100` (`95% CI [0%, 3.7%]`) fit the current `audit/policy.mjs` single-expression R+numeric-CSV grammar.
2. **Any accuracy, precision, or recall claim on real-world errors.** This sample has no labelled ground truth for scientific errors, and `0` Gemini calls were run on Bucket D.
3. **Extrapolation from offline/hand-guided case studies to automated product coverage.** Hand-prepared excerpts (e.g., `audit/venter/`) bypass repository discovery, data-cleaning, and multi-file execution barriers that eliminated `100/100` raw papers here.
4. **Exact language/data composition of the `17/100` large (`> 25 MB`) GitHub repos.** Those used read-only HTML language fallback without downloading full archives.
