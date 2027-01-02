# Adaptive Coverage Funnel Audit (`audit/coverage/`)

Event-window work (`2027-01-01/2027-01-02`) measuring end-to-end paper coverage of the current `audit/policy.mjs` engine on a pre-declared stratified random sample (`N = 100`) of open-access papers linking public repositories.

## Files

- `sampling_protocol.json` — Frozen sampling rules, strata queries, seed (`20270101`), and `policy.mjs` reference criteria.
- `sample.json` — Deterministic `N = 100` stratified sample (`20` per stratum × `5` strata) drawn from Europe PMC.
- `triage.py` — Deterministic static triager mirroring `audit/policy.mjs` lines 6–107 without executing any downloaded code.
- `triage_test.py` — Unit tests verifying Bucket A/B/C/D rules and `policy.mjs` grammar parity.
- `funnel.json` — Complete machine-readable counts, Wilson & Clopper-Pearson 95% CIs, histograms, counterfactuals, and per-record triage labels.
- `summary.md` — One-page plain-language report, extension plan, and unsupported-claims list.

## Reproducing Locally

```powershell
# 1. Run unit tests
python triage_test.py

# 2. Re-run deterministic static triage on the frozen sample (makes network reads only; executes zero author code)
python triage.py --triage
```

To re-draw the sample from scratch (results may shift slightly over time as Europe PMC indexes new papers):

```powershell
python triage.py --sample
```
