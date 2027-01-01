"""Score held-out predictions from aggregate counts. Runs in Adaptive's WASI guest."""
import json
import math


def score(bins):
    if [b["upper"] for b in bins] != [0.3, 0.4, 0.5, 1]:
        raise ValueError("Unexpected probability bins")
    total = successes = true_positives = true_negatives = 0
    errors = []
    for b in bins:
        count = b["count"]
        made = b["makes"]
        if not (isinstance(made, int) and isinstance(count, int) and 0 <= made <= count):
            raise ValueError("Invalid event count")
        total += count
        successes += made
        # Each bin includes its upper bound. A probability of .5 predicts a miss.
        if b["upper"] <= 0.5:
            true_negatives += count - made
        else:
            true_positives += made
        # For binary outcomes, sum((p-y)^2) = sum(p^2) - 2 sum(p*y) + sum(y).
        errors.append(b["sumP2"] - 2 * b["sumPOnMakes"] + made)
    loss = math.fsum(errors) / total
    if not 0 <= loss <= 1:
        raise ValueError("Invalid squared error")
    return total, successes, true_positives, true_positives + true_negatives, loss


with open("summary.json", encoding="utf-8") as stream:
    data = json.load(stream)
n, makes, tp, correct, brier = score(data["shot"])
people_n, people_makes, _, people_correct, people_brier = score(data["player"])
if n != data["complete"] or n != people_n or makes != people_makes:
    raise ValueError("The sample changed between holdout designs")
print("attempts =", n)
print("makes =", makes)
print("detected =", tp)
print("missed =", makes - tp)
print("correct =", correct)
print("accuracy =", correct / n)
print("baseline =", (n - makes) / n)
print("classification_error =", (n - correct) / n)
print("brier =", brier)
print("playerAccuracy =", people_correct / n)
print("playerBrier =", people_brier)
