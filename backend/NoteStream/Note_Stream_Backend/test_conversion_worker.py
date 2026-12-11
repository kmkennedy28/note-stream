from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, Mock, patch

from conversion_worker import ConversionError, chunks, extract_document, run_job, transcribe, translate


class WorkerTests(IsolatedAsyncioTestCase):
    async def test_transcription_preserves_segment_order(self):
        with TemporaryDirectory() as temp:
            directory = Path(temp)
            for number in (1, 0):
                (directory / f"segment-{number:06}.mp3").write_bytes(b"test")
            create = AsyncMock(side_effect=[SimpleNamespace(text="hola"), SimpleNamespace(text="mundo")])
            client = SimpleNamespace(audio=SimpleNamespace(transcriptions=SimpleNamespace(create=create)))
            with patch("conversion_worker.convert_file"):
                self.assertEqual(await transcribe(client, directory / "video.avi", directory), "hola\n\nmundo")
            self.assertEqual(create.await_count, 2)

    async def test_translation_rejects_incomplete_result(self):
        create = AsyncMock(return_value=SimpleNamespace(status="incomplete", output_text="partial"))
        client = SimpleNamespace(responses=SimpleNamespace(create=create))
        with self.assertRaises(ConversionError):
            await translate(client, "hola")

    async def test_failed_job_is_finished_with_its_lease(self):
        execute = AsyncMock(return_value=SimpleNamespace(data=True))
        request = SimpleNamespace(execute=execute)
        with patch("conversion_worker.process", side_effect=ConversionError("No speech was detected.")):
            database = SimpleNamespace(rpc=Mock(return_value=request))
            await run_job(database, None, {"id": "job", "lease": "lease"})
        name, arguments = database.rpc.call_args.args
        self.assertEqual(name, "finish_material_conversion")
        self.assertEqual(arguments["p_lease"], "lease")
        self.assertEqual(arguments["p_error"], "No speech was detected.")
        self.assertIsNone(arguments["p_text"])

    def test_text_extraction_and_chunk_boundaries(self):
        with TemporaryDirectory() as temp:
            directory = Path(temp)
            source = directory / "notes.txt"
            source.write_text("first second third", encoding="utf-8-sig")
            self.assertEqual(list(chunks(extract_document(source, directory), 8)), ["first", "second", "third"])
