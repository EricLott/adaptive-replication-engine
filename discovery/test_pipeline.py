import tempfile
from pathlib import Path
import unittest
from corpus import checked_xml, digest, paragraphs, write, xml
from report import validate
from screen import locked
import check

class PipelineTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        write(self.root/"search.json", {"size":2})
        self.plan={"papers":[{"doi":"10.1/A"},{"doi":"10.1/B"}],
                   "frame_hash":digest((self.root/"search.json").read_bytes())}
        write(self.root/"cohort.json",self.plan)

    def test_search_changes(self):
        self.assertEqual(2,len(locked(self.root)))
        write(self.root/"search.json",{"size":1})
        with self.assertRaisesRegex(ValueError,"Search manifest"):
            locked(self.root)

    def test_duplicate_dois(self):
        self.plan["papers"][1]["doi"]="10.1/a"
        write(self.root/"cohort.json",self.plan)
        with self.assertRaisesRegex(ValueError,"Duplicate"):
            locked(self.root)

    def test_local_source_change(self):
        (self.root/"xml").mkdir()
        (self.root/"xml"/"PMC123.xml").write_bytes(b"<article/>")
        with self.assertRaisesRegex(ValueError,"Input changed"):
            checked_xml(self.root,{"pmcid":"PMC123","sha256":digest(b"other")})

    def test_review_and_results_identity(self):
        rows=[{"paper":p,"signature":"s"} for p in self.plan["papers"]]
        write(self.root/"results.json",rows)
        write(self.root/"run.json",{"signature":"s","results_sha256":digest((self.root/"results.json").read_bytes()),
                                     "cohort_sha256":digest((self.root/"cohort.json").read_bytes())})
        self.assertEqual(validate(self.root)[0],rows)
        write(self.root/"review.json",{"cohort_sha256":"wrong"})
        with self.assertRaisesRegex(ValueError,"different cohort"):
            validate(self.root)
        write(self.root/"results.json",rows[::-1])
        with self.assertRaisesRegex(ValueError,"Digest mismatch"):
            validate(self.root)

    def test_preserve_notation_exclude_figures(self):
        doc=xml(b'<article><body><sec><title>Results</title><p><italic>F</italic>(1, 40) = 3.128, <italic>p</italic> &lt; .05.</p><fig><p>F(1,40) = 2.0, p = .99</p></fig></sec></body></article>')
        body=paragraphs(doc)
        self.assertEqual(len(body),1)
        self.assertEqual(body[0]["section"],"Results")
        hits=check.run(body)
        self.assertEqual([h["status"] for h in hits],["flip"])

    def test_no_matching_across_paragraphs(self):
        self.assertEqual(check.run([{"id":"p1","text":"F(1, 40) = 3.128."},{"id":"p2","text":"p < .05"}]),[])

if __name__=="__main__":
    unittest.main()
