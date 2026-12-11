"""Index private Supabase materials without initializing a transcription provider."""

import argparse
import asyncio
import json
import logging
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory

import httpx
from supabase import acreate_client

from document_extraction import document_sections

LOG = logging.getLogger(__name__)
CONFIG = "gte-small-v1"


def passages(text, location, count):
    text = text.replace("\0", "").strip()
    first_line, separator, _ = text.partition("\n")
    heading = first_line.strip() if separator and count(first_line) <= 45 else ""
    start = 0
    while start < len(text):
        low, high = start + 1, min(len(text), start + 4096)
        while low <= high:
            middle = (low + high) // 2
            if count(text[start:middle]) <= 382:
                low = middle + 1
            else:
                high = middle - 1
        end = max(start + 1, high)
        if end < len(text):
            window = text[start:end]
            boundaries = [m.end() for m in re.finditer(r"\n\s*\n|[.!?]\s+|\s+", window)]
            preferred = [m.end() for m in re.finditer(r"\n\s*\n|[.!?]\s+", window)
                         if count(window[:m.end()]) >= 352]
            if preferred:
                end = start + preferred[-1]
            elif boundaries and boundaries[-1] > len(window) // 2:
                end = start + boundaries[-1]
        passage = text[start:end].strip()
        if passage:
            inference_input = f"{heading}\n\n{passage}" if heading and start else passage
            if count(inference_input) > 480:
                raise ValueError("embedding_input_too_long")
            yield {"text": passage, "input": inference_input, **location}
        if end >= len(text):
            break
        overlap = end
        for boundary in re.finditer(r"\S+", text[start:end]):
            candidate = start + boundary.start()
            if candidate > start and count(text[candidate:end]) <= 72:
                overlap = candidate
                break
        start = overlap


def extract_file(content, suffix, count):
    with TemporaryDirectory() as temp:
        directory = Path(temp)
        source = directory / ("source" + suffix)
        source.write_bytes(content)
        return [chunk for text, location in document_sections(source, directory)
                for chunk in passages(text, location, count)]


async def extract(db, message, count):
    material = (await db.table("materials").select("kind,storage_bucket,storage_path")
                .eq("id", message["material"]).eq("content_version", message["version"])
                .maybe_single().execute())
    if not material or not material.data:
        return []
    row = material.data
    if row["kind"] in {"audio", "video"}:
        transcript = await db.table("transcripts").select("content,search_segments").eq("material_id", message["material"]).single().execute()
        segments = transcript.data["search_segments"]
        if segments:
            return [chunk for segment in segments for chunk in passages(
                segment["text"], {"start": segment["start"], "end": segment["end"]}, count)]
        return list(passages(transcript.data["content"], {}, count))
    content = await db.storage.from_(row["storage_bucket"]).download(row["storage_path"])
    return await asyncio.to_thread(extract_file, content, Path(row["storage_path"]).suffix.lower(), count)


async def process(db, client, queue, job, count):
    message = job["message"]
    args = dict(p_queue=queue, p_id=job["msg_id"], p_attempt=job["read_ct"], p_output=None)
    try:
        async with asyncio.timeout(240):
            if job["read_ct"] > 5:
                args["p_error"] = "attempt_limit"
            elif queue == "search_extract":
                args["p_output"] = await extract(db, message, count)
            else:
                response = (await db.table("document_chunks").select("embedding_input").eq("id", message["chunk"])
                            .eq("input_hash", message["hash"]).maybe_single().execute())
                if response and response.data:
                    result = await client.post("search-embed", json={
                        "config": CONFIG, "input": response.data["embedding_input"],
                    })
                    result.raise_for_status()
                    args["p_output"] = result.json()["embedding"]
        await db.rpc("finish_search_job", args).execute()
    except Exception as exc:
        LOG.warning("Search job %s attempt %s failed (%s)", job["msg_id"], job["read_ct"], type(exc).__name__)
        args.update(p_output=None, p_error="processing_failed")
        await db.rpc("finish_search_job", args).execute()


async def main(options):
    url = os.environ["SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    db = await acreate_client(url, key)
    if options.backfill:
        rows = (await db.rpc("backfill_search", {
            "p_after": options.after, "p_limit": options.batch_size,
            "p_dry_run": options.dry_run, "p_failed_only": options.failed_only,
        }).execute()).data
        print(json.dumps({"count": len(rows), "next_cursor": rows[-1]["material_id"] if rows else None}))
        return

    from tokenizers import Tokenizer
    tokenizer = Tokenizer.from_file(os.environ["GTE_SMALL_TOKENIZER_FILE"])
    tokenizer.no_truncation()
    tokenizer.no_padding()
    LOG.info("Search indexing worker started.")

    def count(text):
        return len(tokenizer.encode(text, add_special_tokens=True).ids)

    async with httpx.AsyncClient(base_url=url + "/functions/v1/", timeout=25,
                                 headers={"Authorization": "Bearer " + key, "apikey": key}) as client:
        while True:
            worked = False
            for queue in ("search_extract", "search_embed"):
                try:
                    jobs = (await db.rpc("claim_search_job", {"p_queue": queue}).execute()).data
                    if jobs:
                        await process(db, client, queue, jobs[0], count)
                        worked = True
                except Exception as exc:
                    LOG.warning("Search queue operation failed (%s)", type(exc).__name__)
            if not worked:
                await asyncio.sleep(2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--backfill", action="store_true")
    parser.add_argument("--after")
    parser.add_argument("--batch-size", type=int, default=50, choices=range(1, 201), metavar="1-200")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--failed-only", action="store_true")
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(main(parser.parse_args()))
