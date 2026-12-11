from io import BytesIO
import unittest

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from search_worker import extract_file, passages


class SearchChunkTests(unittest.TestCase):
    def test_chunk_size_overlap_and_location(self):
        text = " ".join(f"term{i}" for i in range(1000))
        count = lambda passage: len(passage.split()) + 2
        chunks = list(passages(text, {"page": 7}, count))
        self.assertGreater(len(chunks), 2)
        self.assertTrue(all(count(chunk["input"]) <= 382 and chunk["page"] == 7 for chunk in chunks))
        self.assertIn(chunks[1]["text"].split()[0], chunks[0]["text"].split())
        self.assertTrue(chunks[-1]["text"].endswith("term999"))

    def test_plain_text_preserves_readable_passage(self):
        self.assertEqual(extract_file(b"\xef\xbb\xbfNote\n\nParagraph.", ".txt", len), [
            {"text": "Note\n\nParagraph.", "input": "Note\n\nParagraph."},
        ])

    def test_pdf_preserves_physical_page_number(self):
        writer = PdfWriter()
        writer.add_blank_page(width=200, height=200)
        page = writer.add_blank_page(width=200, height=200)
        font = DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        })
        page[NameObject("/Resources")] = DictionaryObject({
            NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
        })
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 12 Tf 10 100 Td (Photosynthesis) Tj ET")
        page.replace_contents(stream)
        output = BytesIO()
        writer.write(output)
        self.assertEqual(extract_file(output.getvalue(), ".pdf", len), [
            {"text": "Photosynthesis", "input": "Photosynthesis", "page": 2},
        ])

    def test_blank_passage(self):
        self.assertEqual(list(passages("  \0 ", {}, len)), [])

    def test_transcript_location_is_preserved(self):
        self.assertEqual(list(passages("Cell membrane", {"start": 2.2, "end": 4.0}, len))[0]["start"], 2.2)
