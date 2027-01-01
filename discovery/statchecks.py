"""Screen adjacent test statistic and p-value pairs in a single plain text paragraph.

Offsets refer to the original Python string. scan() makes no requests and runs
no paper code. A "flip" is only a possible discrepancy at the conventional
0.05 cutoff, conditional on the stated test and unadjusted reference law.
Read the paper to establish the actual analysis, alpha, tails and correction.

Reference formulae:
https://stat.ethz.ch/R-manual/R-devel/library/stats/html/TDist.html
https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Fdist.html
https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Chisquare.html
https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.pearsonr.html
https://dlmf.nist.gov/8.17#v  https://dlmf.nist.gov/8.7  https://dlmf.nist.gov/8.9
"""

import math
import re


_EPS = 2e-14
_ALPHA = 0.05
_FLOOR = 1e-200


def _nonzero(x):
    return x if abs(x) >= _FLOOR else math.copysign(_FLOOR, x)


def _beta(x, a, b):
    """Regularized incomplete beta I_x(a, b), with symmetry near one."""
    if x <= 0 or x >= 1:
        return float(x >= 1)
    if x > (a + 1) / (a + b + 2):
        # Do not recurse. Complement roundoff can otherwise cause a loop.
        return 1 - _beta_fraction(1 - x, b, a)
    return _beta_fraction(x, a, b)


def _beta_fraction(x, a, b):
    log_scale = (math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
                 + a * math.log(x) + b * math.log1p(-x))
    c = 1.0
    d = 1 / _nonzero(1 - x * (a + b) / (a + 1))
    value = d
    for i in range(1, 2049):
        k = a + 2 * i
        even = x * i * (b - i) / ((k - 1) * k)
        odd = -x * (a + i) * (a + b + i) / (k * (k + 1))
        for coefficient in (even, odd):
            c = _nonzero(1 + coefficient / c)
            d = 1 / _nonzero(1 + coefficient * d)
            step = c * d
            value *= step
        if abs(step - 1) < _EPS:
            return math.exp(log_scale) * value / a
    raise ArithmeticError("Beta expansion did not converge")


def _gamma_upper(a, x):
    """Regularized upper incomplete gamma Q(a,x) for the chi-square tail."""
    if x == 0:
        return 1.0
    scale = math.exp(a * math.log(x) - x - math.lgamma(a))
    if x < a + 1:
        total = term = 1 / a
        for i in range(1, 16385):
            term *= x / (a + i)
            total += term
            if term < total * _EPS:
                return 1 - scale * total
    else:
        b = x + 1 - a
        c = 1 / _FLOOR
        total = d = 1 / b
        for i in range(1, 2049):
            b += 2
            k = i * (a - i)
            c = _nonzero(b + k / c)
            d = 1 / _nonzero(b + k * d)
            total *= c * d
            if abs(c * d - 1) < _EPS:
                return scale * total
    raise ArithmeticError("Gamma expansion did not converge")


def _tail(kind, x, df):
    """x is the absolute statistic. Use two-sided t/r/z and upper F/chi2."""
    if kind == "z":
        return math.erfc(x / math.sqrt(2))
    if kind == "t":
        return _beta(df[0] / (df[0] + x * x), df[0] / 2, 0.5)
    if kind == "F":
        return _beta(df[1] / (df[1] + df[0] * x), df[1] / 2, df[0] / 2)
    if kind == "r":
        return _beta(max(0.0, 1 - x * x), df[0] / 2, 0.5)
    if kind == "chi2":
        return _gamma_upper(df[0] / 2, x / 2)
    raise ValueError(kind)


# Preserve offsets by translating only one code point to one code point.
_TRANSLATE = str.maketrans("−–‐﹣－＝＜＞﹤﹥，．（）", "-----=<><>,.()")
_DF = r"\d{1,8}(?:\.\d{1,6})?"
_NUMBER = r"(?:\d{1,9}(?:\.\d{1,12})?|\.\d{1,12})(?:[eE][+-]?\d{1,2})?"
_PAIR = re.compile(
    rf"""
    (?<![\w.])
    (?:
        (?P<t_or_r>[tr])\s*_?\s*[(\[]\s*(?P<single>{_DF})\s*[)\]]
      | f\s*_?\s*(?:[(\[]\s*(?P<f1>{_DF})\s*[,;]\s*(?P<f2>{_DF})\s*[)\]]
                   |(?P<sub1>{_DF})\s*,\s*(?P<sub2>{_DF}))
      | (?:χ|x|chi)\s*\^?\s*[²2]\s*[(\[]\s*(?P<chi>{_DF})
                 (?:\s*[,;]\s*n\s*=\s*[\d, ]+)?\s*[)\]]
      | (?P<z>z)
    )
    \s*=\s*(?P<sign>[+-]?)\s*(?P<stat>{_NUMBER})
    (?:\s*[,;:]\s*|\s+)
    p(?:\s*[-‐]\s*value)?\s*(?P<op><=|>=|[=<>≤≥])\s*(?P<p>{_NUMBER})
    (?![\w%]|[.,]\d|\s*(?:[×*]|[xX]\s*10|%))
    """, re.VERBOSE | re.IGNORECASE,
)
_CAUTION = re.compile(
    r"\b(?:one[- ]?(?:sided|tail(?:ed)?)|single[- ]tailed|directional test|"
    r"adjusted|corrected|correction|bonferroni|holm|sidak|greenhouse|huynh|"
    r"benjamini|fdr|permutation|bootstrap|monte carlo|exact test|spearman|"
    r"kendall|wilcoxon|mann[- ]whitney|partial correlation|cluster[- ]robust)\b",
    re.IGNORECASE,
)


def _half_unit(token):
    mantissa, _, exponent = token.lower().partition("e")
    return 0.5 * 10 ** (int(exponent or 0) - len(mantissa.partition(".")[2]))


def _reported_range(op, p, token):
    if op == "=":
        error = _half_unit(token)
        return max(0, p - error), min(1, p + error)
    return (0.0, p) if op in ("<", "<=") else (p, 1.0)


def _disjoint(lo, hi, left, right):
    # Treat touching intervals as inconclusive. Floating point limits should
    # never create an inconsistency at a boundary.
    return hi < left * (1 - 1e-8) or lo > right * (1 + 1e-8)


def _classify(record, match, text):
    stat, df, kind = record["stat"], record["df"], record["kind"]
    p = float(match["p"])
    op = match["op"].replace("≤", "<=").replace("≥", ">=")
    if (p > 1 or (op == "<" and p == 0) or (op == ">" and p == 1)
            or any(d <= 0 or d > 1_000_000 for d in df)
            or (kind in ("F", "chi2") and stat < 0)
            or (kind == "r" and abs(stat) > 1)):
        return "review", "Invalid or unsupported statistic, p-value or degrees of freedom."

    # Monotone in the absolute statistic. Keep rounded fractional df fixed
    # here, then abstain on discrepancies where their uncertainty matters.
    error = _half_unit(match["stat"])
    lo = _tail(kind, abs(stat) + error, df)
    hi = _tail(kind, max(0.0, abs(stat) - error), df)
    raw = _tail(kind, abs(stat), df)
    if not (0 <= lo <= raw <= hi <= 1):
        return "review", "Numerical limits prevent a stable comparison."
    record.update(computed=raw, lower=lo, upper=hi)
    left, right = _reported_range(op, p, match["p"])
    if not _disjoint(lo, hi, left, right):
        if lo <= _ALPHA <= hi or (op == "=" and left <= _ALPHA <= right):
            return "review", "Rounding allows more than one decision near .05."
        return "consistent", "Reported p overlaps the range allowed by the displayed statistic."

    if any(not d.is_integer() for d in df):
        return "review", "Check the adjusted or fractional degrees of freedom."
    context = text[max(0, match.start() - 160):match.end() + 100]
    caution = _CAUTION.search(context)
    if caution:
        return "review", "Check alternative methods mentioned nearby: " + caution.group()
    if kind in ("t", "r", "z") and (
        not _disjoint(lo / 2, hi / 2, left, right)
        or not _disjoint(1 - hi / 2, 1 - lo / 2, left, right)
    ):
        return "review", "A one-sided test could explain this p-value."
    if lo == 0 or hi == 1 and raw == 1:
        return "review", "Check the numerical boundary of the statistic."

    reported_below = right < _ALPHA or (op == "<" and p == _ALPHA)
    reported_above = left >= _ALPHA
    if (reported_below and lo > _ALPHA + 1e-9) or (reported_above and hi < _ALPHA - 1e-9):
        return "flip", "Reported and recomputed p lie on opposite sides of .05 after rounding."
    if lo <= _ALPHA <= hi or (op == "=" and left <= _ALPHA <= right):
        return "review", "The discrepancy is sensitive to rounding at .05."
    return "mismatch", "Reported p and reference p do not overlap after rounding."


def scan(text: str) -> list[dict]:
    """Check complete local pairs. Unparsed text is outside the denominator.

    lower and upper are p bounds from nearest-unit rounding of the statistic,
    at fixed degrees of freedom. They are not statistical confidence limits.
    Null computed fields indicate an invalid or numerically unsupported pair.
    """
    normalized = text.translate(_TRANSLATE)
    findings = []
    for m in _PAIR.finditer(normalized):
        if m["z"]:
            kind, df = "z", []
        elif m["chi"]:
            kind, df = "chi2", [float(m["chi"])]
        elif m["single"]:
            kind, df = m["t_or_r"].lower(), [float(m["single"])]
        else:
            kind = "F"
            df = [float(m["f1"] or m["sub1"]), float(m["f2"] or m["sub2"])]
        record = {
            "start": m.start(), "end": m.end(), "kind": kind, "df": df,
            "stat": float(m["sign"] + m["stat"]), "reported": m["op"] + " " + m["p"],
            "computed": None, "lower": None, "upper": None,
        }
        try:
            status, reason = _classify(record, m, normalized)
        except (ArithmeticError, ValueError):
            status, reason = "review", "Numerical limits prevent a stable comparison."
        record.update(status=status, reason=reason)
        findings.append(record)
    return findings
