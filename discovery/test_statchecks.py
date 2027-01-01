"""Regression tests for the standalone paragraph screen. Run unittest from discovery/."""

import json
import math
import unittest

if __package__:
    from .statchecks import _tail, scan
else:
    from statchecks import _tail, scan


class DistributionTests(unittest.TestCase):
    def test_reference_critical_values(self):
        for kind, df, stat in [
            ("z", [], 1.959963984540054),
            ("t", [10], 2.2281388519649385),
            ("F", [5, 10], 3.3258345304130112),
            ("chi2", [10], 18.307038053275146),
            ("r", [2], 0.95),
        ]:
            with self.subTest(kind=kind):
                self.assertAlmostEqual(_tail(kind, stat, df), .05, places=10)

    def test_against_elementary_special_cases(self):
        # A t variable with one degree of freedom is standard Cauchy.
        # For 2 and 4 df, chi-square survival has a closed form.
        for x in (0, .01, .12, .8, 1.0, 2.5, 3.5, 7., 25., 80.):
            self.assertAlmostEqual(_tail("t", x, [1]), 1 - 2 * math.atan(x) / math.pi, 11)
            self.assertAlmostEqual(_tail("F", x, [2, 2]), 1 / (1 + x), 12)
            self.assertAlmostEqual(_tail("chi2", x, [2]), math.exp(-x / 2), 12)
            self.assertAlmostEqual(_tail("chi2", x, [4]), (1 + x / 2) * math.exp(-x / 2), 12)

    def test_distribution_equivalences(self):
        for df in (1., 5., 9.3, 22., 1520., 1e5):
            for x in (.1, 1.4, 2.9):
                expected = _tail("t", x, [df])
                self.assertAlmostEqual(_tail("F", x ** 2, [1, df]), expected, places=9)
                self.assertAlmostEqual(_tail("r", x / math.sqrt(df + x ** 2), [df]), expected, places=9)
                self.assertAlmostEqual(_tail("z", x, []), _tail("chi2", x ** 2, [1]), places=11)


class ParagraphTests(unittest.TestCase):
    def test_offsets_and_direction(self):
        sample = "Group 🧪. t (12) = −2.179, p = .05. Next χ² (3, N = 31) = 10.4, p < 0.01."
        first, second = scan(sample)
        self.assertEqual(first["stat"], -2.179)
        self.assertEqual(first["df"], [12])
        self.assertEqual(first["status"], "review")
        self.assertEqual(sample[first["start"]:first["end"]], "t (12) = −2.179, p = .05")
        self.assertEqual(second["kind"], "chi2")
        self.assertEqual(second["reported"], "< 0.01")
        self.assertEqual(second["status"], "mismatch")
        self.assertEqual(sample[second["start"]:second["end"]], "χ² (3, N = 31) = 10.4, p < 0.01")
        self.assertLess(second["lower"], second["computed"])
        self.assertGreater(second["upper"], second["computed"])

    def test_clear_flips_and_non_flips(self):
        for text, expected in [
            ("t(12)=0.54, p < .05", "flip"),
            ("F(1, 28) = 12.34, P = 0.29", "flip"),
            ("F[3,45] = 0.44; p ≤ 0.01", "flip"),
            ("chi2(2) = 14.02, p ≥ 0.05", "flip"),
            ("χ2 (1) = 0.235, p = .0004", "flip"),
            ("r(22) = −.100, p=.02", "flip"),
            ("z = −0.316 p < .001", "flip"),
            ("F1, 25 = 2.2, p >= .05", "consistent"),
            ("t(25)=−2.060, p=.05", "review"),
            ("t(12)=0.54, p <= .05", "mismatch"),
            ("χ2(2) = 12.00, p = .002", "consistent"),
            ("χ2(2) = 12.00, p = .003", "mismatch"),
            ("χ2(2) = 12.0, p = .003", "consistent"),
            ("z = 3.29, p = 1e-3", "consistent"),
            ("r（2）＝.56，p＝.44", "consistent"),
            ("t(12) = 1.8, p < 0.05", "review"),
            ("F(1.5, 22.2)=8.00, p=.43", "review"),
        ]:
            with self.subTest(text=text):
                item, = scan(text)
                self.assertEqual(item["status"], expected)
                self.assertTrue(item["reason"])
                json.dumps(item, allow_nan=False)

    def test_adjusted_or_invalid_pairs(self):
        for prefix in ["Holm correction. ", "One-sided. ", "Greenhouse-Geisser ", "Permutation "]:
            self.assertEqual(scan(prefix + "t(30) = 1.00, p = .01")[0]["status"], "review")
        for text in ["r(29) = 2.1, p < .05", "χ²(1) = -1, p = .3",
                     "F(0, 30) = 4, p = .5", "t(1) = 5, p = 8"]:
            item, = scan(text)
            self.assertEqual(item["status"], "review")
            self.assertIsNone(item["computed"])

    def test_skip_ambiguous_or_unsupported_forms(self):
        for text in ["t(20) = 1.5, beta=9, p=0.3", "t(20) = 2.1",
                     "test(20) = 2.1, p < .05", "r = 0.04, p < .05",
                     "r(42) = .44, p = 0,045", "r(42) = .44, p = 2 × 10−3",
                     "r(42) = .44, p = 4.5%", "r(42) = .44, p.adj = .0001"]:
            self.assertEqual(scan(text), [], text)


if __name__ == "__main__":
    unittest.main()
