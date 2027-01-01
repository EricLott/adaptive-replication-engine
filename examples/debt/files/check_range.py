"""Recompute an equal-country mean on the published correction workbook's rows."""
import csv
from decimal import Decimal, InvalidOperation, ROUND_HALF_EVEN


def read(name):
    with open(name, encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def integer(text):
    value = int(text)
    if str(value) != text:
        raise ValueError("Use whole numbers without leading zeros.")
    return value


setting, = read("range.csv")
start, end = (integer(setting[key]) for key in ("first_row", "last_row"))
rows = read("countries.csv")
ids = [integer(row["sheet_row"]) for row in rows]
if ids != list(range(30, 50)):
    raise ValueError("The correction workbook has exactly one record per row from 30 to 49.")
if not ids[0] <= start <= end <= ids[-1]:
    raise ValueError("Choose an ordered range within rows 30 to 49.")

included, omitted = [], []
year_count = 0
for row, number in zip(rows, ids):
    years = integer(row["high_debt_years"])
    text = row["mean_growth_pct"]
    if years < 0 or years > 64 or (years == 0) != (text == ""):
        raise ValueError("Inconsistent data in row " + str(number))
    # The workbook stores unavailable means as text. AVERAGE ignores those cells.
    if not text:
        continue
    try:
        value = Decimal(text)
    except InvalidOperation as exc:
        raise ValueError("Invalid country growth in row " + str(number)) from exc
    if not value.is_finite() or abs(value) > 10000:
        raise ValueError("Expected a finite growth percentage in row " + str(number))
    if start <= number <= end:
        included.append(value)
        year_count += years
    else:
        omitted.append(f"{row['country']} (L{number}, {years} years)")

if not included:
    raise ValueError("No numeric country averages in the selected range.")
mean = sum(included) / len(included)
print(f"Formula: AVERAGE(L{start}:L{end})")
print("Numeric cells outside the range: " + (", ".join(omitted) or "none"))
print(f"Mean before display rounding: {mean:.15f}%")
print(f"mean_growth = {mean.quantize(Decimal('0.0001'), rounding=ROUND_HALF_EVEN)}")
print(f"countries = {len(included)}")
print(f"country_years = {year_count}")
