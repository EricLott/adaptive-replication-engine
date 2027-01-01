import unittest

if __package__:
    from .effectchecks import scan
else:
    from effectchecks import scan


class EffectTests(unittest.TestCase):
    def one(self, text, status):
        rows = scan(text)
        self.assertEqual(len(rows), 1, rows)
        self.assertEqual(rows[0]["status"], status, rows)
        return rows[0]

    def test_f(self):
        for name in ("ηp²", "η²p", "ηₚ²", "partial η²", "partial eta-squared", "η p 2"):
            with self.subTest(name=name):
                row = self.one(f"F(2, 20) = 2.5, p = .100, {name} = .20.", "consistent")
                self.assertAlmostEqual(row["computed"], .2)
                self.assertLess(row["lower"], .2)
                self.assertGreater(row["upper"], .2)
        self.one("F[1, 20] = 5.00, p < .05, ηp² = .04", "mismatch")
        self.one("F(1,20)=5.0, ηp²=.201", "consistent")
        self.one("Welch F(1,20)=5.0, ηp²=.90", "review")

    def test_no_implicit_effect(self):
        for text in ("F(1,15) = 2.0, η²=.30", "t(3)=1, r=.8", "t(0)=2, partial r=.90",
                     "F(1,15)=1.0, adjusted R²=.5", "F(1,15)=2, ηp²=.01e-2"):
            self.assertEqual(scan(text), [], text)

    def test_partial_r(self):
        row = self.one("A: t(3) = −1.00, partial r = −.50.", "consistent")
        self.assertAlmostEqual(row["computed"], -.5)
        self.one("t(3) = −1.00, partial r = +.50", "mismatch")

    def test_interval(self):
        self.one("OR = 1.12, 95% CI 1.03–1.22, p < .05", "consistent")
        self.one("aOR = 1.2, 95% CI (0.98,1.50), p = .01", "flip")
        self.one("β = −0.3, p > .05, 95% CI [−.49, −.11]", "flip")
        self.one("OR=1.2 (95% CI: 1.00 to 1.50), p = .01", "review")
        self.one("r=.2, 95% CI [.15,.35], p=.05", "review")
        self.one("OR=1.2, 95% CI [.90,1.4], p<.10", "review")
        self.one("B = .4, 95% CI [.02,.08]", "mismatch")
        self.one("Bootstrap B = .4, 95% CI [.02,.08]", "review")
        self.assertEqual(scan("B = .4, 90% CI [.02,.08]"), [])

    def test_percent(self):
        row = self.one("12 of 15 (75%)", "mismatch")
        self.assertEqual(row["computed"], 80)
        self.one("We had 600/1,200 (50.0%).", "consistent")
        self.one("Enrollment was 33.3% (1/3).", "consistent")
        self.one("Enrolled 43 (56%) of 100 volunteers.", "mismatch")
        self.one("Weighted count 1/3 (50%).", "review")
        self.assertEqual(scan("4/0 (30%), 55/3 (53%) and 2.2/3 (1%)."), [])

    def test_multiple_and_offsets(self):
        sentence = "β = −.1, 95% CI [−.6, .4], p = .4"
        text = f"📝 20/40 (50%) and {sentence}. And 20 of 40 (80%)."
        rows = scan(text)
        self.assertEqual([r["status"] for r in rows], ["consistent", "consistent", "mismatch"])
        self.assertEqual(text[rows[1]["start"]:rows[1]["end"]], sentence)


if __name__ == "__main__":
    unittest.main()
