"""Draws a stratified sample of flagged occurrences from the evaluation run
(evaluation/data/scans/*.json, evaluation/data/results.json) for RQ3's manual
validation: is each flagged occurrence a genuine instance of its smell?

Sampling rule:
  - Group all occurrences by smell type (5 groups).
  - Per smell: if the group has fewer than MIN_PER_SMELL occurrences, take all
    of them; otherwise take a fixed-seed random sample of MIN_PER_SMELL.
  - If the resulting total is below TARGET_TOTAL_MIN, top up by drawing more
    random samples from the two largest pools until the total reaches
    TARGET_TOTAL_MIN-TARGET_TOTAL_MAX.

For each sampled occurrence, the flagged line range plus a few lines of
context is pulled from the actual checked-out repository source (still on
disk under evaluation/data/repos/ from run_evaluation.py) and written to
validation/sample.json for manual review via validation/review.html.

Usage:
    python validation/sample_occurrences.py
"""

import argparse
import json
import random
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

SEED = 20260701
MIN_PER_SMELL = 10
TARGET_TOTAL_MIN = 50
TARGET_TOTAL_MAX = 60
CONTEXT_LINES = 3

SMELL_LABELS = {
    "god_view": "God View",
    "loop_object_creation": "Object Creation in Loops",
    "fat_model": "Fat Model",
    "missing_prefetch_related": "Missing prefetch/select_related",
    "complex_template_logic": "Complex Template Logic",
}


def load_occurrences(results_path: Path, scans_dir: Path) -> list[dict]:
    """Every occurrence across the sample, tagged with its repo's full_name
    and on-disk checkout directory name (results.json is the source of truth
    for the full_name <-> scan-file mapping, since '/' -> '__' isn't always
    reversible from the filename alone)."""
    results = json.loads(results_path.read_text(encoding="utf-8"))
    occurrences = []
    for repo in results:
        if "error" in repo:
            continue
        full_name = repo["full_name"]
        dest_name = full_name.replace("/", "__")
        scan_file = scans_dir / f"{dest_name}.json"
        for occ in json.loads(scan_file.read_text(encoding="utf-8")):
            occurrences.append({**occ, "repo": full_name, "dest_name": dest_name})
    return occurrences


def extract_snippet(repos_dir: Path, dest_name: str, file: str, line_start: int, line_end: int) -> str:
    path = repos_dir / dest_name / file
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return "<source unavailable>"
    lo = max(1, line_start - CONTEXT_LINES)
    hi = min(len(lines), line_end + CONTEXT_LINES)
    return "\n".join(lines[lo - 1 : hi])


def stratified_sample(occurrences: list[dict], rng: random.Random) -> list[dict]:
    by_smell: dict[str, list[dict]] = {smell: [] for smell in SMELL_LABELS}
    for occ in occurrences:
        by_smell[occ["smell_type"]].append(occ)

    sampled: dict[str, list[dict]] = {}
    for smell, pool in by_smell.items():
        if len(pool) <= MIN_PER_SMELL:
            sampled[smell] = list(pool)
        else:
            sampled[smell] = rng.sample(pool, MIN_PER_SMELL)

    total = sum(len(v) for v in sampled.values())
    if total < TARGET_TOTAL_MIN:
        # Top up from the two largest pools (by remaining, unsampled items),
        # largest first, until the total lands in [TARGET_TOTAL_MIN, TARGET_TOTAL_MAX].
        # Track "already sampled" by identity (id()), not dict equality, since
        # two distinct occurrences could otherwise compare equal by value.
        sampled_ids = {smell: {id(o) for o in sampled[smell]} for smell in sampled}
        remaining_by_smell = {
            smell: [o for o in pool if id(o) not in sampled_ids[smell]] for smell, pool in by_smell.items()
        }
        largest_two = sorted(remaining_by_smell, key=lambda s: len(remaining_by_smell[s]), reverse=True)[:2]
        needed = TARGET_TOTAL_MIN - total
        topped_up = 0
        while total < TARGET_TOTAL_MIN and any(remaining_by_smell[s] for s in largest_two):
            for smell in largest_two:
                if total >= TARGET_TOTAL_MAX:
                    break
                pool = remaining_by_smell[smell]
                if not pool:
                    continue
                take = min(len(pool), max(1, (needed + 1) // 2))
                picked = rng.sample(pool, take)
                sampled[smell].extend(picked)
                for p in picked:
                    pool.remove(p)
                total += take
                topped_up += take
            needed = TARGET_TOTAL_MIN - total
            if all(not remaining_by_smell[s] for s in largest_two):
                break

    return sampled


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", default=str(REPO_ROOT / "evaluation/data/results.json"))
    parser.add_argument("--scans-dir", default=str(REPO_ROOT / "evaluation/data/scans"))
    parser.add_argument("--repos-dir", default=str(REPO_ROOT / "evaluation/data/repos"))
    parser.add_argument("--out", default=str(REPO_ROOT / "validation/sample.json"))
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()

    print(f"Random seed: {args.seed}")
    rng = random.Random(args.seed)

    occurrences = load_occurrences(Path(args.results), Path(args.scans_dir))
    pool_sizes = {smell: 0 for smell in SMELL_LABELS}
    for occ in occurrences:
        pool_sizes[occ["smell_type"]] += 1

    sampled_by_smell = stratified_sample(occurrences, rng)

    print(f"\n{'Smell':32s} {'Pool size':>10s} {'Sample size':>12s}")
    for smell in SMELL_LABELS:
        print(f"{SMELL_LABELS[smell]:32s} {pool_sizes[smell]:>10d} {len(sampled_by_smell[smell]):>12d}")
    total_sampled = sum(len(v) for v in sampled_by_smell.values())
    print(f"{'TOTAL':32s} {sum(pool_sizes.values()):>10d} {total_sampled:>12d}")

    repos_dir = Path(args.repos_dir)
    sample_records = []
    idx = 1
    for smell in SMELL_LABELS:
        for occ in sampled_by_smell[smell]:
            snippet = extract_snippet(
                repos_dir, occ["dest_name"], occ["file"], occ["line_start"], occ["line_end"]
            )
            sample_records.append(
                {
                    "id": f"occ-{idx:03d}",
                    "repo": occ["repo"],
                    "file": occ["file"],
                    "line_range": (
                        str(occ["line_start"])
                        if occ["line_start"] == occ["line_end"]
                        else f"{occ['line_start']}-{occ['line_end']}"
                    ),
                    "smell": SMELL_LABELS[smell],
                    "message": occ["message"],
                    "code_snippet": snippet,
                    # First line number of code_snippet within the source file,
                    # so the review tool can render accurate line numbers.
                    "snippet_start_line": max(1, occ["line_start"] - CONTEXT_LINES),
                    "genuine": None,
                    "note": "",
                }
            )
            idx += 1

    rng.shuffle(sample_records)  # avoid reviewing all-God-View-then-all-Fat-Model in a block

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(sample_records, indent=2), encoding="utf-8")
    print(f"\nWrote {len(sample_records)} sampled occurrences to {out_path}")


if __name__ == "__main__":
    main()
