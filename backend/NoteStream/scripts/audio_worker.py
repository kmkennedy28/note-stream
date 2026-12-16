# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["faster-whisper==1.2.1", "av==16.1.0", "httpx>=0.28,<1"]
# ///
"""Run with uv run scripts/audio_worker.py on a trusted backend machine."""
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timedelta, timezone
from io import BytesIO
import logging
import os
import time
from urllib.parse import quote

import httpx

MAX_BYTES = 25_000_000


def load_model():
    from faster_whisper import WhisperModel
    return WhisperModel("base.en", device="cpu", compute_type="int8", cpu_threads=4)


def transcribe(model, audio):
    segments, info = model.transcribe(BytesIO(audio), language="en", beam_size=1, vad_filter=True)
    timed = []
    for segment in segments:
        text = segment.text.replace("\0", "").strip()
        if text:
            # Whisper may round the last timestamp past the audio track.
            end = min(segment.end, info.duration)
            timed.append(dict(text=text, start=min(segment.start, end), end=end))
    if not timed:
        raise ValueError("No speech detected")
    text = " ".join(item["text"] for item in timed)
    return dict(p_text=text, p_segments=timed, p_language="en", p_duration=info.duration,
                p_chunks=[text[i:i+1000] for i in range(0, len(text), 1000)], p_error=None)


def download(client, job):
    if not 0 < job["byte_size"] <= MAX_BYTES:
        raise ValueError("Invalid file size")
    path = quote(job["bucket"] + "/" + job["object_path"])
    content = bytearray()
    with client.stream("GET", "/storage/v1/object/authenticated/" + path) as response:
        response.raise_for_status()
        for block in response.iter_bytes(65536):
            if len(content) + len(block) > MAX_BYTES:
                raise ValueError("Recording too large")
            content.extend(block)
    return content


def process_one(client, model):
    # The existing claim RPC checks ownership, storage and the lease atomically.
    route = "/rest/v1/material_conversions"
    rows = client.get(route, params={
        "select": "material_id,owner_id,status,materials!inner(kind,status)",
        "materials.kind": "in.(audio,video)", "materials.status": "eq.ready",
        "action": "eq.transcribe",
        "or": "(status.eq.queued,and(status.eq.running,lease_expires.lt.now))",
        "order": "created_at.asc", "limit": 10,
    }).raise_for_status().json()
    for row in rows:
        jobs = client.post("/rest/v1/rpc/claim_local_transcription", json={
            "p_material_id": row["material_id"], "p_owner_id": row["owner_id"], "p_retry": row["status"] == "running",
        }).raise_for_status().json()
        if not jobs:
            continue
        job = jobs[0]
        claim = dict(p_id=job["job_id"], p_claim=job["claim_token"])
        try:
            audio = download(client, job)
            with ThreadPoolExecutor(max_workers=1) as pool:
                task = pool.submit(transcribe, model, audio)
                # Renew only our lease during long lectures.
                while not wait([task], timeout=60).done:
                    expiry = datetime.now(timezone.utc) + timedelta(minutes=3)
                    client.patch(route, params={"id": "eq." + job["job_id"],
                        "lease": "eq." + job["claim_token"], "status": "eq.running"},
                        json={"lease_expires": expiry.isoformat()}).raise_for_status()
                result = task.result()
        except Exception as error:
            logging.warning("Media processing failed (%s)", type(error).__name__)
            result = dict(p_text=None, p_chunks=None, p_segments=None, p_duration=None,
                          p_language=None, p_error="Could not transcribe this recording. Check for an audio track with clear speech and retry.")
        client.post("/rest/v1/rpc/complete_searchable_transcription",
                    json={**claim, **result}).raise_for_status()
        return True
    return False


def main():
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    model = load_model()
    print("Local media worker ready (base.en, CPU INT8)", flush=True)
    with httpx.Client(base_url=os.environ["SUPABASE_URL"], timeout=60,
                      headers={"apikey": key, "Authorization": "Bearer " + key}) as client:
        while True:
            try:
                if not process_one(client, model):
                    time.sleep(5)
            except httpx.HTTPError as error:
                logging.warning("Media queue unavailable (%s)", type(error).__name__)
                time.sleep(15)


if __name__ == "__main__":
    main()
