# Venter et al. · NO₂ calculation

This example tests one published percentage. It starts from the archived daily observations and predictions in the [authors’ repository](https://github.com/NINAnor/covid19-air-pollution/tree/35f5069042e5bc4c93df9091b4828f556d8f48ab). Read the [original paper](https://doi.org/10.1073/pnas.2006853117) with the [2023 correction](https://doi.org/10.1073/pnas.2320514120) for the reference claim.

## Rebuild and check

Use Python 3.11 or later from the Adaptive repository root. No third-party packages are required. This command downloads five pinned files into memory, checks their SHA-256 hashes, and compares both rebuilt JSON files with the local copies.

```sh
python3 -I audit/venter/generate.py --check
```

For an offline check, add `--archive-root PATH` with the location of the extracted upstream repository containing `SCR`, `DATA` and `LICENSE`. Use the original file bytes with Unix line endings. Omit `--check` only when deliberately regenerating both files. The generator reads the R source as text. It never executes downloaded software.

## What the case contains

1. [case.json](case.json) contains the paper excerpt and the exact source at [lines 337–348](https://github.com/NINAnor/covid19-air-pollution/blob/35f5069042e5bc4c93df9091b4828f556d8f48ab/SCR/Station_analysis.R#L337-L348) and [lines 453–462](https://github.com/NINAnor/covid19-air-pollution/blob/35f5069042e5bc4c93df9091b4828f556d8f48ab/SCR/Station_analysis.R#L453-L462). Blank lines preserve original positions between the two blocks. The reference claim is a 60% decline, represented as a signed change of −60%. The tolerance is half a percentage point because the publication rounds to whole percentages. One percentage point is the demo threshold for material change. It has no statistical significance interpretation.
2. The CSV inside that file contains country means for observed and predicted concentrations and the population weight `pop18`. The generator selects complete NO₂ rows of type `mean` strictly after each country’s saved lockdown date. It averages 1,892 country-days into 33 rows, ordered by country code. It does not compute the published percentage or a proposed alternative.
3. [provenance.json](provenance.json) records the source revision, SHA-256 hashes, selected line ranges, dates, sample counts, and row order. The case field hashes cover decoded UTF-8 strings. These checks identify the inputs. They cannot establish that a model or an interpretation is correct.

## Limits of the comparison

The executable unit is the country-level point estimate and its population-weighted mean. The archived plot label at [line 364](https://github.com/NINAnor/covid19-air-pollution/blob/35f5069042e5bc4c93df9091b4828f556d8f48ab/SCR/Station_analysis.R#L364) explicitly states the original formula. Compare that definition with the wording in the correction. A different result under a proposed definition does not establish intent or invalidate the entire study.

The input table uses the saved lockdown calendar, rather than reconstructing dates from three policy series. The preparation uses ISO country codes for joins. The authors’ R script instead joins by country names. Some saved prediction series differ from the selection rules in the current source. The authors describe manual data transfers and truncated upstream climate files in their README. Matching the rounded percentage does not establish an exact reconstruction of the 2023 model.

No weather model, station preparation, charts, confidence intervals or other pollutants are rerun in this example. The prepared table and the source excerpt must stay identical between the two executions except for the approved patch to the source.

## Attribution

Zander S. Venter, Kristin Aunan, Sourangsu Chowdhury and Jos Lelieveld, *COVID-19 lockdowns cause global air pollution declines*, PNAS (2020), corrected in 2023. The code repository includes a [CC0 1.0 dedication](https://github.com/NINAnor/covid19-air-pollution/blob/35f5069042e5bc4c93df9091b4828f556d8f48ab/LICENSE). Adaptive produced the derived input table. The short excerpt from the correction is quoted separately, with attribution.
