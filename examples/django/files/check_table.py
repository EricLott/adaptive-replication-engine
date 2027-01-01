"""ARE adapter. Call the authors' functions without writing their LaTeX files."""
import sys
sys.path.insert(0, "validation")
import compute_precision as source

rows = source.load_verdicts(source.REPO_ROOT / "evaluation/data/rq3_manual_validation.csv")
summary = source.aggregate(rows)["overall"]
print("precision =", source._precision(summary))
print("genuine =", summary["genuine"])
print("reviewed =", summary["total"])
