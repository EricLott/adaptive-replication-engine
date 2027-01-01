# Five missing rows

A calculation can match a workbook exactly and still leave out data. Use this example to compare two ranges in the authors’ 2013 correction to *Growth in a Time of Debt*.

## Try it

1. In Adaptive, select **Studies → Debt and growth**. The engine checks a 20-row extract offline. It should reproduce the shorter formula.
2. Select **Include all 20 rows**. Adaptive changes the last row from 44 to 49 in a separate copy. It keeps the country means, years and weights fixed. Choose **Run log** for both calculations.
3. To run both steps from the installed command prompt, use `are demo debt`. On Linux use `./are demo debt`. Use `are inspect STUDY_ID --json` for the full record. No model or internet access is needed.

| What to compare | Short range | Full range |
| --- | ---: | ---: |
| Cell L51 | `AVERAGE(L30:L44)` | `AVERAGE(L30:L49)` |
| Country rows in range | 15 | 20 |
| Numeric means | 7 | 8 |
| Country-years from column H | 71 | 96 |
| Average annual real GDP growth | −0.0222% | +0.3014% |

The difference is **+0.3236 percentage points**. In the high-debt column, Denmark, Canada, Austria and Australia have no numeric mean. Belgium contributes a mean of about +2.5668% over 25 years. Each country with a numeric value has equal weight. The year counts describe coverage. They do not weight the average.

## Verify it without Adaptive

1. Get the [archived workbook](https://web.archive.org/web/20181126010623id_/http://www.carmenreinhart.com/user_uploads/data/41_data.xlsx) linked from [Reinhart’s correction page](https://carmenreinhart.com/debt-and-growth/). The [Harvard publication page](https://rogoff.scholars.harvard.edu/publications/growth-time-debt) also lists a detailed worksheet. Use the archived copy for the file check.
2. Inspect `Summary_with_coding_error!L51` and `Summary_Corrected!L51`. Display at least four decimal places in a separate calculation if the cells look rounded. The same inputs appear in B30:B49, H30:H49 and L30:L49 on both sheets.
3. For a direct test using just the first sheet, calculate `=AVERAGE(Summary_with_coding_error!L30:L44)` and `=AVERAGE(Summary_with_coding_error!L30:L49)` in a disposable copy. Excel ignores text in a range. Do not replace unavailable values with zeros.
4. Test endpoints 46 and 47. The mean changes sign when L47 enters the range. That row points to `Belgium!L184`. Its mean uses `L118:L180` and 25 selected years.
5. For a separate calculation, use Python 3.10 or later and `python verify_workbook.py PATH_TO_41_data.xlsx` from this directory. No third-party packages are needed. This check reads the unedited archived workbook. It computes country means from annual GDP growth (C) using the workbook’s high-debt flags (H). It checks both formulas, their stored results and the 20-row extract. It requires the original workbook bytes.

The archived file has SHA-256 `6889d6e225e4c2d194b1fab19b1bde5bcd0a440d3477753aa8653cf923951278`. The package contains only the 20 factual records needed for this check. The column `mean_growth_pct` retains the numeric values saved in the workbook. Empty fields correspond to the text `n.a.`.

## How to describe the evidence

- The [2010 paper, Figure 2](https://rogoff.scholars.harvard.edu/sites/g/files/omnuum5901/files/rogoff/files/growth_in_time_debt_aer.pdf#page=3) covered advanced economies in 1946–2009. Its high-debt mean was −0.1%. Our starting value comes from a later workbook.
- Senator Kent Conrad discussed the study’s 90% threshold in the [US Senate on July 11, 2011, S4462](https://www.govinfo.gov/content/pkg/CREC-2011-07-11/pdf/CREC-2011-07-11-senate.pdf#page=2). This documents use in debate. It cannot tell us which decisions depended on this particular estimate.
- The [independent replication by Herndon, Ash and Pollin](https://peri.umass.edu/wp-content/uploads/joomla/images/WP322.pdf#page=8) identified the omission. Their 2.2% result also changes coverage and weighting. The authors and replicators differ on how to interpret the results.
- The [authors’ correction, pages 4 and 8](https://carmenreinhart.com/wp-content/uploads/2020/02/36_data.pdf#page=8) separates a cleanup from the omitted rows. Their one-decimal values are −0.1% as published, 0.0% after cleanup, and +0.3% after expanding the range. Reporting more digits makes the small negative sign visible.
- We use the authors’ classifications as recorded. For example, the Greece sheet marks 2008 and 2009 as included even though B131 and B132 contain text dots. Both runs keep those observations. This comparison isolates the endpoint, without judging any classification, the economic hypothesis or the effect of public debt.

The study uses a reviewed Python reconstruction. It does not scan arbitrary spreadsheets for mistakes. This example is independent of the authors and the university.
