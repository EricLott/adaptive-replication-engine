"""Read the authors' archived 2013 workbook, without running Excel or Adaptive.

Use Python 3.10+ with the unedited archived copy of 41_data.xlsx. This script
does not download anything or execute macros, links or worksheet formulas.
"""
import csv
import hashlib
import math
import re
import sys
import xml.etree.ElementTree as ET
from io import BytesIO
from pathlib import Path
from statistics import fmean
from zipfile import ZipFile

SHA256 = "6889d6e225e4c2d194b1fab19b1bde5bcd0a440d3477753aa8653cf923951278"
SHORT = "Summary_with_coding_error"
FULL = "Summary_Corrected"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def compare(actual, reference, location):
    require(math.isclose(actual, reference, rel_tol=0, abs_tol=1e-12),
            f"{location}: {actual} differs from {reference}")


def read_sheet(archive, names, shared_strings, name):
    # Sheet order agrees with worksheet numbering in this specific pinned archive.
    path = f"xl/worksheets/sheet{names.index(name) + 1}.xml"
    xml = ET.fromstring(archive.read(path))
    cells = {}
    formulas = {}
    shared = {}
    for cell in xml.iterfind(".//{*}c"):
        address = cell.get("r")
        value = cell.findtext("{*}v")
        cells[address] = shared_strings[int(value)] if cell.get("t") == "s" else value
        formula = cell.find("{*}f")
        if formula is None:
            continue
        text = formula.text
        if formula.get("t") == "shared":
            sid = formula.get("si")
            if text:
                shared[sid] = (address, text)
            elif address.startswith("L"):
                # Only same-row, relative, single-column AVERAGE ranges are needed.
                origin, template = shared[sid]
                m = re.fullmatch(r"AVERAGE\(([A-Z])(\d+):\1(\d+)\)", template)
                if m and origin[0] == m[1] and origin[1:] == address[1:]:
                    text = f"AVERAGE(L{m[2]}:L{m[3]})"
        formulas[address] = text
    return cells, formulas


def check(path):
    require(path.stat().st_size == 1060176, "Use the original archive file without resaving it.")
    source = path.read_bytes()
    require(hashlib.sha256(source).hexdigest() == SHA256, "Unexpected workbook version.")
    with ZipFile(BytesIO(source)) as archive:
        names = [e.get("name") for e in ET.fromstring(archive.read("xl/workbook.xml")).find("{*}sheets")]
        strings = ["".join(e.itertext()) for e in ET.fromstring(archive.read("xl/sharedStrings.xml"))]
        def sheet(name):
            return read_sheet(archive, names, strings, name)

        left, lf = sheet(SHORT)
        right, rf = sheet(FULL)
        for addr in (f"{col}{i}" for i in range(30, 50) for col in "BHL"):
            require(left[addr] == right[addr], "Different source values at " + addr)
        means = {}
        records = []
        notes = []
        for i in range(30, 50):
            country = left[f"B{i}"]
            count = int(left[f"H{i}"])
            mean = left[f"L{i}"]
            records.append([str(i), country, str(count), "" if mean == "n.a." else mean])
            if not count:
                require(mean == "n.a.", f"{country}: unexpected zero-count value")
                continue

            # Recalculate each contributing mean from the annual growth column C
            # and the workbook's own high-debt membership indicator H.
            tab, result_cell = lf[f"L{i}"].split("!")
            data, formula = sheet(tab)
            span = re.fullmatch(r"AVERAGE\(L(\d+):L(\d+)\)", formula[result_cell])
            require(span, f"{tab}: expected a country range at {result_cell}")
            growth = []
            for j in range(int(span[1]), int(span[2]) + 1):
                if data[f"H{j}"] == "1":
                    year = data[f"A{j}"]
                    number = float(data[f"C{j}"])
                    compare(number, float(data[f"L{j}"]), f"{tab} L{j}")
                    growth.append(number)
                    if data.get(f"B{j}") in (None, ".", "n.a."):
                        notes.append(f"{tab} {year}, B{j}")
            require(len(growth) == count, f"{tab}: wrong number of years")
            means[i] = fmean(growth)
            compare(means[i], float(mean), f"{SHORT}!L{i}")
            unit = "year" if count == 1 else "years"
            print(f"L{i}  {country:<13} {count:2} {unit:<5}   {means[i]:+.8f}%")

        results = []
        for name, cells, formulas, stop in ((SHORT, left, lf, 44), (FULL, right, rf, 49)):
            expression = f"AVERAGE(L30:L{stop})"
            require(formulas["L51"] == expression, f"{name}: unexpected formula")
            used = [i for i in means if i <= stop]
            years = sum(int(cells[f"H{i}"]) for i in used)
            require(years == int(cells["H51"]), "Country-year total differs")
            result = fmean(means[i] for i in used)
            compare(result, float(cells["L51"]), name + "!L51")
            print(f"{name}!L51 = {expression} = {result:+.12f}%  ({len(used)} means, {years} country-years)")
            results.append(result)
        print(f"Change: {results[1]-results[0]:+.12f} percentage points")
        require([i for i in means if i > 44] == [47], "Unexpected numeric omissions")
        if notes:
            print("Workbook classifications preserved despite nonnumeric debt:", ", ".join(notes))

    # This optional cross-check happens only after the independent calculation.
    extract = Path(__file__).resolve().parent / "files" / "countries.csv"
    if extract.exists():
        with extract.open(encoding="utf-8-sig", newline="") as src:
            reader = csv.reader(src)
            require(next(reader) == ["sheet_row", "country", "high_debt_years", "mean_growth_pct"],
                    "Unexpected extract columns")
            require(list(reader) == records, "The local extract differs from the workbook.")
        print("All 20 local records agree with the two worksheet ranges.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python verify_workbook.py PATH_TO_41_data.xlsx")
    try:
        check(Path(sys.argv[1]))
    except (OSError, ValueError, KeyError, TypeError) as problem:
        sys.exit(f"Could not verify: {problem}")
