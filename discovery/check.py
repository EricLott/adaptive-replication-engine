"""Run in the WASI guest or directly for transparent cross-checking."""
import json
import statchecks
import effectchecks


def run(paragraphs):
    found = []
    for p in paragraphs:
        for module in (statchecks, effectchecks):
            for hit in module.scan(p["text"]):
                if not 0 <= hit["start"] < hit["end"] <= len(p["text"]):
                    raise ValueError("Invalid source span")
                found.append(dict(hit, passage=p["id"]))
    return found


if __name__ == "__main__":
    with open("paragraphs.json", encoding="utf-8") as f:
        rows = run(json.load(f))
    if not rows:
        print("No comparable test-statistic pairs were found.")
    else:
        print("candidate_count =", sum(r["status"] in ("flip", "mismatch") for r in rows))
    print(json.dumps(rows, ensure_ascii=False, allow_nan=False, separators=(",", ":")))
