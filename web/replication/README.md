# Reproduce the validation check

**Check the published classification claim.** The paper reports 78% accuracy and a .22 error rate. Adaptive counts correct predictions and separately calculates mean squared probability error. The independent refit gives 2,025 correct classifications in 3,013 attempts, or 67.21%. Predicting a miss every time gives 2,027 correct, or 67.28%. The difference of two correct decisions does not establish a population difference.

## 1. Verify the source

This work uses [Mascret et al. (2016), PLOS ONE, DOI 10.1371/journal.pone.0157215](https://doi.org/10.1371/journal.pone.0157215) and the accompanying [S2 data](https://pmc-oa-opendata.s3.amazonaws.com/PMC4911116.1/pone.0157215.s002.csv) and [S3 script](https://pmc-oa-opendata.s3.amazonaws.com/PMC4911116.1/pone.0157215.s003.R). The captions appear transposed. File contents identify the CSV and R program. The source material is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adaptive produced a new implementation, new model fits and aggregate tables. The authors have not endorsed this analysis.

Use Node.js 22.15 or later from the repository root. To download the pinned public S2 CSV to memory, recompute both sets of held-out predictions and compare the resulting summary with the released file, run

```sh
node web/replication/refit.mjs --fetch
```

For an offline check, replace `--fetch` with the path to an existing copy of S2. The script checks its SHA-256 before parsing the input. No R code runs. The downloaded data, row indices, participant identifiers, features and individual predictions stay out of the published output.

## 2. Inspect the analysis

1. [refit.mjs](refit.mjs) applies the complete-case filter from the analysis script. Of 3,040 original attempts, 3,013 have complete measurements. They come from 19 people. An unpenalized logistic regression with 13 predictors and an intercept reproduces the likelihood-ratio statistic of 32.636 near Table 1.
2. Withhold each attempt, refit the model on the other attempts and predict the outcome of the withheld attempt. Repeat with each participant withheld as a sensitivity check. The latter exercise has a different target, prediction for unseen participants.
3. [summary.json](summary.json) groups predictions into probability intervals with inclusive upper bounds. S3 defines a predicted success as a probability greater than 0.5 in a separate classification branch. We apply that threshold to held-out predictions. The grouping preserves every decision at that threshold.
4. For a binary outcome `y` and prediction `p`, the total squared error is `sum(p²) − 2 × sum(p × y) + sum(y)`. The summary stores these components as `sumP2`, `sumPOnMakes` and `makes`. We round the probability sums to nine decimal places. The mean squared error is 0.219829056. Subtracting it from one gives 78.02%, which rounds to the published number.
5. The optional validation branch in S3 is disabled by default. When enabled, it calls [R's cv.glm](https://stat.ethz.ch/R-manual/R-devel/library/boot/html/cv.glm.html) with the default squared error measure. Its value explains the published percentage. The exact historical settings and the researchers' intent remain unknown. The separate experimental findings require their own tests.

## 3. Check the two execution modes

- **Server.** [The server adapter](../verify-study.mjs) imports the fixed summary and [score.py](score.py) into a temporary Adaptive study. The installed CLI runs the calculation and replays it. The adapter checks both outputs against a separate JavaScript implementation and verifies the exported report. Model outputs never enter this recipe. Model fitting occurs offline.
- **Static browser.** [The browser verifier](static.mjs) recalculates the metrics from the summary and checks them against a previously generated [CLI receipt](receipt.json). The browser does not launch the CLI. SHA-256 identifies the archived inputs and results. It does not authenticate whoever produced them.

Run the offline browser tests with `node web/verify-study.test.mjs`. Set `ARE_CLI` to the absolute path of a complete Adaptive CLI installation to include the live local replay test. This test needs no Gemini key.

## 4. Refresh the evidence deliberately

For maintainers only, adding `--write` after the input argument regenerates the summary. Check the full data provenance and review any change before updating the summary digest in [common.mjs](common.mjs). Run `node web/replication/record.mjs PATH_TO_ARE` to replace the archived receipt from a fresh run and replay. Review the result before updating the receipt digest in [static.mjs](static.mjs). Each receipt has new run IDs. The digests use UTF-8 bytes of compact JSON from `JSON.stringify`. The CLI recipe uses LF line breaks in the Python file. Run the tests again before publication.
