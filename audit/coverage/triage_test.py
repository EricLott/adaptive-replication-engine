#!/usr/bin/env python3
"""Unit tests for deterministic triage and policy.mjs grammar mirror."""

import unittest

from triage import PolicyValidationError, classify_repo_result, validate_r_script_and_csv


VALID_CSV = "country_id,observed,predic,pop18\n1,10,20,100\n2,15,25,200\n"
VALID_R = "val <- (observed - predic) / observed * 100\nresult <- weighted.mean(val, pop18)\n"


class TriagePolicyTests(unittest.TestCase):
    def test_valid_bucket_d_study(self) -> None:
        meta = validate_r_script_and_csv("check.R", VALID_R, VALID_CSV)
        self.assertEqual(meta["columns"], 4)
        self.assertEqual(meta["steps"], 2)

    def test_unused_intermediate_rejected(self) -> None:
        bad_r = "tmp <- observed - predic\nresult <- mean(observed)\n"
        with self.assertRaises(PolicyValidationError) as ctx:
            validate_r_script_and_csv("check.R", bad_r, VALID_CSV)
        self.assertEqual(ctx.exception.code, "unused_intermediate")

    def test_too_many_assignments_rejected(self) -> None:
        lines = [f"v{i} <- observed + {i}" for i in range(1, 9)]
        lines.append("result <- mean(v8)")
        with self.assertRaises(PolicyValidationError) as ctx:
            validate_r_script_and_csv("check.R", "\n".join(lines), VALID_CSV)
        self.assertEqual(ctx.exception.code, "too_many_steps")

    def test_external_function_lm_rejected(self) -> None:
        bad_r = "result <- lm(observed ~ predic)\n"
        with self.assertRaises(PolicyValidationError):
            validate_r_script_and_csv("check.R", bad_r, VALID_CSV)

    def test_non_numeric_csv_rejected(self) -> None:
        bad_csv = "country,observed\nA,NA\n"
        with self.assertRaises(PolicyValidationError) as ctx:
            validate_r_script_and_csv("check.R", "result <- mean(observed)\n", bad_csv)
        self.assertEqual(ctx.exception.code, "csv_non_numeric")

    def test_classify_buckets(self) -> None:
        paper = {
            "sample_id": "P001",
            "stratum_id": "biomedical_clinical",
            "pmcid": "PMC1",
            "doi": "10.1/a",
            "pub_year": "2024",
            "paper_license": "cc by",
        }
        # Bucket A: no link
        res_a = classify_repo_result(paper, None, [])
        self.assertEqual(res_a["bucket"], "A")

        # Bucket B: Python + CSV
        res_b = classify_repo_result(
            paper,
            {
                "fetch_status": "ok",
                "languages": {"Python": 2},
                "data_formats": {".csv": 1},
                "r_packages": {},
                "r_files": [],
                "csv_files": [],
                "repo_license": "mit",
            },
            [{"host": "github", "url": "https://github.com/a/b"}],
        )
        self.assertEqual(res_b["bucket"], "B")

        # Bucket C: Base R + CSV but fails policy.mjs (e.g. lm)
        res_c = classify_repo_result(
            paper,
            {
                "fetch_status": "ok",
                "languages": {"R": 1},
                "data_formats": {".csv": 1},
                "r_packages": {},
                "r_files": [("analysis.R", 30, b"fit <- lm(observed ~ predic)\n")],
                "csv_files": [("data.csv", len(VALID_CSV), VALID_CSV.encode())],
                "repo_license": "mit",
            },
            [{"host": "github", "url": "https://github.com/a/b"}],
        )
        self.assertEqual(res_c["bucket"], "C")

        # Bucket D: Passes policy.mjs
        res_d = classify_repo_result(
            paper,
            {
                "fetch_status": "ok",
                "languages": {"R": 1},
                "data_formats": {".csv": 1},
                "r_packages": {},
                "r_files": [("check.R", len(VALID_R), VALID_R.encode())],
                "csv_files": [("data.csv", len(VALID_CSV), VALID_CSV.encode())],
                "repo_license": "mit",
            },
            [{"host": "github", "url": "https://github.com/a/b"}],
        )
        self.assertEqual(res_d["bucket"], "D")


if __name__ == "__main__":
    unittest.main()
