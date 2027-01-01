"""Local checks of adjacent, explicitly linked statistics in a paragraph.

Screening only. A mismatch requires inspection of the source, design and code.
Offsets refer to the supplied text. Bounds allow half a last printed digit.
Conventional linear-model identities and limitations:
https://easystats.github.io/effectsize/reference/F_to_eta2.html
https://easystats.github.io/effectsize/reference/t_to_r.html
"""

import math
import re


# Each translation is one character, keeping the original offsets intact.
_CHARS = str.maketrans("−–﹣－²ₚ⁻", "----2p-")
_DEC = r"(?:[0-9]{1,10}(?:\.[0-9]{1,12})?|\.[0-9]{1,12})"
_N = _DEC + r"(?![\w%]|[.,][0-9])"
_S = rf"[+-]?\s*{_N}"
_LINK = r"\s*[,;:]\s*"
_P = rf"p\s*(?P<op><=|>=|=|≤|≥|<|>)\s*(?P<p>{_N})"
_ETA = (
    r"(?:partial\s*(?:η|eta)\s*(?:\^?\s*2|[-\s]*squared)"
    r"|(?:η|eta)\s*(?:_?\s*p\s*\^?\s*2|\^?\s*2\s*_?\s*(?:partial|p)))"
)
_F = re.compile(
    rf"(?<!\w)F\s*[(\[]\s*(?P<a>\d{{1,9}})\s*[,;]\s*(?P<b>\d{{1,9}})"
    rf"\s*[\])]\s*=\s*(?P<v>{_N}){_LINK}(?:{_P}{_LINK})?"
    rf"{_ETA}\s*=\s*(?P<e>{_N})", re.I,
)
_T = re.compile(
    rf"(?<!\w)t\s*[(\[]\s*(?P<b>\d{{1,9}})\s*[\])]\s*=\s*(?P<v>{_S})"
    rf"{_LINK}(?:{_P}{_LINK})?(?:partial\s+r|r\s*_?\s*partial)\s*=\s*(?P<e>{_S})", re.I,
)
_NONSTANDARD = re.compile(
    r"\b(?:welch|satterthwaite|greenhouse|kenward|huynh|mixed[- ]effects?|"
    r"mixed models?|robust|permutation|adjusted|corrected|bootstr\w*|"
    r"one[- ](?:sided|tailed)|bayesian|bonferroni|multiplicity|imput\w*)\b", re.I,
)
_LABEL = r"a?OR|a?RR|a?HR|odds ratio|risk ratio|hazard ratio|B|β|beta|r|d|MD|SMD|mean difference"
_POINT = rf"(?<![\w-])(?P<label>{_LABEL})\s*=\s*(?P<v>{_S})"
_JOIN = r"(?:\s*[,;:]\s*|\s+|\s*\(\s*)"
_CI = (
    rf"95\s*%\s*(?:CI|confidence interval)\s*[:=]?\s*[\[(]?\s*"
    rf"(?P<lo>[+-]?\s*{_DEC})\s*(?:,|;|\bto\b|-)\s*(?P<hi>{_S})\s*[\])]?"
)
_POINT_P_CI = re.compile(rf"{_POINT}{_JOIN}{_P}{_JOIN}{_CI}", re.I)
_POINT_CI = re.compile(rf"{_POINT}{_JOIN}{_CI}(?:{_LINK}{_P})?", re.I)
_COUNT = r"(?:[0-9]{1,3}(?:,[0-9]{3}){1,2}|[0-9]{1,9})"
_RATIO = rf"(?P<x>{_COUNT})\s*(?:/|\bout of\b|\bof\b)\s*(?P<n>{_COUNT})"
_PERCENT = r"(?P<pct>[0-9]{1,3}(?:\.[0-9]{1,8})?|\.[0-9]{1,8})\s*%"
_RATIOS = [
    re.compile(rf"(?<![\w.,/+-]){expr}(?![\w/]|[.,][0-9])", re.I)
    for expr in (
        rf"{_RATIO}\s*\(\s*{_PERCENT}\s*\)",
        rf"{_PERCENT}\s*\(\s*{_RATIO}\s*\)",
        rf"(?P<x>{_COUNT})\s*\(\s*{_PERCENT}\s*\)\s*of\s+(?P<n>{_COUNT})(?!\s*%)",
    )
]
_WEIGHTED = re.compile(r"\b(?:weighted|weighted percentages|adjusted|imputed|survey weights)\b", re.I)


def _value(token):
    return float("".join(token.split()))


def _bounds(token):
    places = len(token.partition(".")[2])
    radius = .5 * 10 ** -places
    return _value(token) - radius, _value(token) + radius


def _compatible(lo, hi, token):
    left, right = _bounds(token)
    return lo <= right + 1e-12 and hi >= left - 1e-12


def _row(m, kind, stat, df, reported, computed, lower, upper, status, reason):
    return dict(start=m.start(), end=m.end(), kind=kind, stat=stat, df=df,
                reported=reported, computed=computed, lower=lower, upper=upper,
                status=status, reason=reason)


def _effect(m, is_f, cautious):
    b = int(m["b"])
    v = _value(m["v"])
    if not b:
        return
    if is_f:
        a = int(m["a"])
        if not a:
            return
        kind, df = "partial_eta_squared", f"{a},{b}"
        rule = "Conventional partial eta squared = F × df1 / (F × df1 + df2)."

        def convert(x):
            return max(x, 0) * a / (max(x, 0) * a + b)
    else:
        kind, df = "partial_r", str(b)
        rule = "Signed partial r = t / sqrt(t² + df) for the same coefficient."

        def convert(x):
            return x / math.sqrt(x * x + b)

    low, high = map(convert, _bounds(m["v"]))
    status = "consistent" if _compatible(low, high, m["e"]) else "mismatch"
    if cautious:
        status, rule = "review", rule + " Verify the model or correction before comparing."
    elif status == "mismatch":
        rule += " Printed precision does not explain the difference. Check the model and label."
    return _row(m, kind, v, df, m["e"], convert(v), low, high, status, rule)


def _interval(m, cautious):
    """The computed field here is the parsed point estimate, not a recovered p-value."""
    label = m["label"].lower()
    null = 1 if label.endswith(("or", "rr", "hr", "ratio")) else 0
    v = _value(m["v"])
    lo, hi = _value(m["lo"]), _value(m["hi"])
    l0, l1 = _bounds(m["lo"])
    h0, h1 = _bounds(m["hi"])
    v0, v1 = _bounds(m["v"])
    p = m["p"]
    reported = f'95% CI [{m["lo"]}, {m["hi"]}]'
    if p:
        reported += f' p {m["op"]} {p}'
    reason = f"Printed {m['label']} and interval. Null = {null}."
    status = "consistent"
    if cautious or (null == 1 and min(lo, hi, v) <= 0) or (p and _value(p) > 1):
        status, reason = "review", reason + " Check the scale, test and interval method."
    elif lo > hi or v1 < l0 - 1e-12 or v0 > h1 + 1e-12:
        status = "mismatch"
        reason += " Reversed bounds or point outside interval. Inspect interval construction."
    elif p:
        # A decision conflict requires a strict conclusion on both sides even
        # when the printed endpoints or exact p are rounded.
        op = m["op"]
        pv = _value(p)
        pl, ph = _bounds(p)
        significant = ((op == "<" and pv <= .05) or (op in ("≤", "<=") and pv < .05)
                       or (op == "=" and ph < .05 - 1e-12))
        nonsig = ((op in (">", "≥", ">=") and pv >= .05)
                  or (op == "=" and pl >= .05 + 1e-12))
        inside = l1 < null - 1e-12 and h0 > null + 1e-12
        outside = l0 > null + 1e-12 or h1 < null - 1e-12
        if (inside and significant) or (outside and nonsig):
            status = "flip"
            reason += " The 95% interval and p disagree at .05 if the same two-sided method was used."
        elif not ((inside and nonsig) or (outside and significant)):
            status, reason = "review", reason + " Precision or inequality leaves significance unresolved."
    return _row(m, "estimate_ci", v, "", reported, v, l0, h1, status, reason)


def scan(text: str) -> list[dict]:
    """Screen one paragraph. Leave unlinked or ambiguous notation ungraded."""
    normalized = text.translate(_CHARS)
    cautious = bool(_NONSTANDARD.search(normalized))
    findings = []
    for pattern in (_F, _T):
        for match in pattern.finditer(normalized):
            result = _effect(match, pattern is _F, cautious)
            if result:
                findings.append(result)
    for pattern in (_POINT_CI, _POINT_P_CI):
        for m in pattern.finditer(normalized):
            findings.append(_interval(m, cautious))
    weighted = bool(_WEIGHTED.search(normalized))
    for pattern in _RATIOS:
        for m in pattern.finditer(normalized):
            x, n = (int(m[key].replace(",", "")) for key in ("x", "n"))
            if not n or x > n:
                continue
            effect = 100 * x / n
            status = "consistent" if _compatible(effect, effect, m["pct"]) else "mismatch"
            rule = f"Unweighted 100 × {x} / {n}. Verify the denominator and rounding convention."
            if weighted:
                status, rule = "review", rule + " Weighting or adjustment may apply."
            findings.append(_row(m, "count_percent", x, str(n), m["pct"] + "%",
                                 effect, effect, effect, status, rule))
    return sorted(findings, key=lambda x: x["start"])
