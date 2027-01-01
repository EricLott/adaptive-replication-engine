"""Offline tests. No real model, key or HTTP connection is used."""

import json
import unittest
from unittest.mock import patch

if __package__:
    from . import gemini_reader as reader
else:
    import gemini_reader as reader


TITLE = "Study of attention"
PASSAGES = {
    "abstract": "We found that attention improved in the cue condition.",
    "p.8": "Our primary comparison yielded t(24) = −3.2, p < .01 with paired observations.",
}
KEY = "simulated-only-key"
VALID = {
    "supported": True, "claim_id": "abstract", "claim": "attention improved in the cue condition",
    "passage_id": "p.8", "quote": "t(24) = −3.2, p < .01", "check": "t_p",
    "if_unsupported": "If this test lacks support, review the reported improvement in attention.",
}


def reply(**changes):
    return {
        "status": "completed", "id": "test-request", "usage": {
            "total_input_tokens": 77, "total_output_tokens": 45, "total_thought_tokens": 2,
            "total_tokens": 124, "total_cached_tokens": True, "total_tool_use_tokens": -1,
            "unexpected": "discard",
        },
        "steps": [{"type": "model_output", "content": [
            {"type": "text", "text": json.dumps({**VALID, **changes})}
        ]}],
    }


class GeminiReaderTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(reader.os.environ, {"GEMINI_API_KEY": KEY})
        env.start()
        self.addCleanup(env.stop)
        network = patch.object(reader.http.client, "HTTPSConnection")
        self.https = network.start()
        self.addCleanup(network.stop)
        self.client = self.https.return_value
        self.response = self.client.getresponse.return_value
        self.response.status = 200

    def read(self, response=None, passages=None):
        self.response.read.return_value = json.dumps(response if response is not None else reply()).encode()
        return reader.propose(TITLE, PASSAGES if passages is None else passages)

    def test_bound_request_and_checked_usage(self):
        result = self.read()
        self.https.assert_called_once_with("generativelanguage.googleapis.com", timeout=45)
        request = self.client.request.call_args
        self.assertEqual(request.args, ("POST", "/v1beta/interactions"))
        self.assertEqual(request.kwargs["headers"]["x-goog-api-key"], KEY)
        self.assertNotIn(KEY.encode(), request.kwargs["body"])
        body = json.loads(request.kwargs["body"])
        self.assertFalse(body["store"])
        self.assertNotIn("tools", body)
        self.assertEqual(json.loads(body["input"][0]["text"]), {"title": TITLE, "passages": PASSAGES})
        self.assertEqual(result["quote"], VALID["quote"])
        self.assertEqual(result["request_id"], "test-request")
        self.assertEqual(result["usage"], {"total_input_tokens": 77, "total_output_tokens": 45,
                                           "total_thought_tokens": 2, "total_tokens": 124})
        self.assertEqual(len(result["input_sha256"]), 64)
        self.assertNotIn(KEY, str(result))
        self.client.close.assert_called_once()

    def test_abstention_and_missing_usage(self):
        response = reply(**{k: "" if k != "supported" else False for k in VALID})
        response.pop("usage")
        response["id"] = KEY
        result = self.read(response)
        self.assertIs(result["supported"], False)
        self.assertEqual(result["usage"], {})
        self.assertNotIn("request_id", result)

    def test_invalid_evidence_and_actions(self):
        for changes in [
            {"claim_id": "p.8"}, {"passage_id": "missing"}, {"quote": "t(24) = 3.2, p < .01"},
            {"quote": "t(24) = −3.2"}, {"claim": "attention declined in the cue condition"},
            {"check": "f_p"}, {"check": "are run"}, {"command": "anything"},
            {"if_unsupported": "The paper is wrong."}, {"if_unsupported": "If false, see https://test.invalid"},
            {"supported": 1}, {"supported": False}, {"if_unsupported": "If supported " + KEY},
        ]:
            with self.subTest(fields=list(changes)), self.assertRaises(reader.ProposalError):
                self.read(reply(**changes))

    def test_invalid_envelopes(self):
        for change in [{"status": "in_progress"}, {"steps": []},
                       {"steps": [{"type": "model_output", "content": []}]},
                       {"steps": [{"type": "model_output", "content": [{"type": "text",
                                  "text": '{"supported":true,"supported":false}'}]}]}]:
            with self.assertRaisesRegex(reader.ProposalError, "model_response"):
                self.read({**reply(), **change})

    def test_incomplete_numeric_span_or_ambiguous_quote(self):
        for text in [VALID["quote"] + "9", VALID["quote"] + "e-2", VALID["quote"] * 2]:
            with self.assertRaisesRegex(reader.ProposalError, "source_mismatch"):
                self.read(passages={**PASSAGES, "p.8": text})

    def test_other_supported_check_types(self):
        for check, quote in [
            ("f_p", "F(2, 12) = 8.5, p = .005"),
            ("chi2_p", "χ²(2) = 9.5, p < .01"),
            ("r_p", "r(35) = .28, p > .05"),
            ("z_p", "z = −2.5, p = .012"),
            ("partial_eta_squared", "F(1, 18) = 2.0, partial η² = .10"),
        ]:
            with self.subTest(check=check):
                result = self.read(reply(check=check, quote=quote), {**PASSAGES, "p.8": quote})
                self.assertEqual(result["check"], check)

    def test_invalid_input_never_opens_network(self):
        for passages in [{}, {"p1": " "}, {"p2": "a" * 60_001}, {"p3": KEY}, {"": "missing ID"}]:
            with self.assertRaisesRegex(reader.ProposalError, "source_invalid"):
                self.read(passages=passages)
        with patch.dict(reader.os.environ, {"GEMINI_API_KEY": ""}):
            with self.assertRaisesRegex(reader.ProposalError, "model_auth"):
                self.read()
        self.https.assert_not_called()

    def test_no_redirect_or_remote_error_leak(self):
        for code, expected in [(302, "model_http"), (401, "model_auth"), (429, "model_quota")]:
            self.response.status = code
            with self.assertRaisesRegex(reader.ProposalError, expected):
                self.read()
        self.response.read.assert_not_called()
        self.client.request.side_effect = TimeoutError(KEY)
        with self.assertRaisesRegex(reader.ProposalError, "^model_timeout$"):
            self.read()
        self.assertEqual(self.client.request.call_count, 4)

    def test_overlarge_reply(self):
        self.response.read.return_value = b"x" * (reader.MAX_REPLY + 1)
        with self.assertRaisesRegex(reader.ProposalError, "model_response"):
            reader.propose(TITLE, PASSAGES)
        self.response.read.assert_called_once_with(reader.MAX_REPLY + 1)


if __name__ == "__main__":
    unittest.main()
