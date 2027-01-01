# Screen published studies

The discovery tools select a public paper cohort, scan article text for supported numerical comparisons, and call the Adaptive CLI to check those comparisons. The report shows signals for a person to review. A signal does not establish an error or a correction. The tools do not run authors’ code or assess a study’s scientific validity.

## Requirements

- Python 3.12 or later
- Adaptive Replication Engine CLI 0.1.1 or later
- Internet access for paper search and source retrieval

The scanner and coordinator use Python’s standard library. Gemini proposals are optional and off by default. Enabling them sends selected excerpts to Google and can incur charges. Use only sources you are allowed to process, and set a budget before you enable calls.

## Run a new screen

Keep run data outside the source checkout. The following commands show the workflow. Replace the example paths with paths on your computer.

```powershell
$run = Join-Path $HOME 'are-discovery\frames-run'
$prior = Join-Path $HOME 'are-discovery\prior-cohort.json'
$cli = 'C:\path\to\are.exe'

python discovery/frame.py $run
python discovery/expand.py $run $prior --count 1000
python discovery/parallel_screen.py $run --cli $cli --workers 5
python discovery/report.py $run
python discovery/audit.py $run --full --cli $cli
```

`frame.py` records the search frame. `expand.py` takes a prior cohort JSON file with a `papers` array, excludes papers already in that cohort, checks availability signals, and locks the requested cohort before screening. `parallel_screen.py` runs the cohort through isolated CLI libraries. `report.py` writes `index.html` in the run folder. `audit.py` checks the cohort, results, report inputs, and recorded file fingerprints. The `--full` option also checks local source and CLI records when they are present.

The search service and archive can change. Save the generated run folder to preserve the exact cohort and inputs. Keep article bodies, result files, and run history private unless you have reviewed their contents and have permission to share them.

## Review signals

The scanner supports a limited set of printed statistics and comparisons. It cannot reconstruct every table, supplement, analysis, or test. Check the paper version, test family, degrees of freedom, tail, adjustments, units, and calculation before interpreting a signal. Search for later corrections. Do not state that a result is new or that a study is wrong without independent evidence.

## Optional repository inventory

`repos.py` can inventory public links found in a cohort’s paper text. It is offline by default. Its explicit service flags can make bounded GET requests to GitHub or Zenodo. It does not download or execute repository files. Review the script’s help and the source permissions before use.

## Data and privacy

Run files can include paper titles, authors, identifiers, quoted text, computed values, and local execution records. Keep them outside the source checkout. Do not commit generated run folders, private research records, credentials, or downloaded article bodies. Check every file before you share an output report.
