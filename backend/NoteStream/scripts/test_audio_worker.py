import json
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

import httpx

import audio_worker


class AudioWorkerTests(unittest.TestCase):
    def setUp(self):
        self.saved = []
        self.jobs = [dict(job_id="job", claim_token="token",
                          byte_size=3, bucket="private", object_path="lecture 1.wav")]
        self.client = httpx.Client(base_url="https://test.invalid",
                                   transport=httpx.MockTransport(self.respond))
        self.addCleanup(self.client.close)
        self.model = Mock()

    def respond(self, request):
        path = request.url.path
        if path == "/rest/v1/material_conversions":
            self.assertEqual(request.url.params["materials.kind"], "in.(audio,video)")
            return httpx.Response(200, json=[dict(material_id="m", owner_id="o", status="queued")])
        if path.endswith("/claim_local_transcription"):
            self.assertFalse(json.loads(request.content)["p_retry"])
            return httpx.Response(200, json=self.jobs)
        if path == "/storage/v1/object/authenticated/private/lecture 1.wav":
            return httpx.Response(200, content=b"wav")
        self.assertTrue(path.endswith("/complete_searchable_transcription"))
        self.saved.append(json.loads(request.content))
        return httpx.Response(200, json=True)

    def test_timed_transcript(self):
        segment = SimpleNamespace(start=0.25, end=1, text=" Hello")
        self.model.transcribe.return_value = ([segment], SimpleNamespace(duration=2))
        self.assertTrue(audio_worker.process_one(self.client, self.model))
        saved, = self.saved
        self.assertEqual(saved["p_claim"], "token")
        self.assertEqual(saved["p_text"], "Hello")
        self.assertEqual(saved["p_segments"], [dict(start=0.25, end=1, text="Hello")])

    def test_final_timestamp_stays_inside_recording(self):
        segment = SimpleNamespace(start=0, end=2, text="Hello")
        self.model.transcribe.return_value = ([segment], SimpleNamespace(duration=1.81))
        result = audio_worker.transcribe(self.model, b"wav")
        self.assertEqual(result["p_segments"][0]["end"], 1.81)

    def test_lost_claim_skips_download_and_inference(self):
        self.jobs.clear()
        self.assertFalse(audio_worker.process_one(self.client, self.model))
        self.model.transcribe.assert_not_called()
        self.assertFalse(self.saved)

    def test_silent_recording_fails(self):
        self.model.transcribe.return_value = ([], None)
        with self.assertLogs(level="WARNING"):
            audio_worker.process_one(self.client, self.model)
        self.assertTrue(self.saved[0]["p_error"])
        self.assertIsNone(self.saved[0]["p_text"])

    def test_oversize_recording_skips_inference(self):
        self.jobs[0]["byte_size"] = audio_worker.MAX_BYTES + 1
        with self.assertLogs(level="WARNING"):
            audio_worker.process_one(self.client, self.model)
        self.model.transcribe.assert_not_called()
        self.assertTrue(self.saved[0]["p_error"])
