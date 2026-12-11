"""Generate previews from private, short-lived NoteStream Storage links."""

import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic
from threading import BoundedSemaphore
from urllib.parse import unquote, urlsplit

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

router = APIRouter()
OFFICE = {".doc", ".docx", ".rtf", ".odt", ".ppt", ".pptx", ".odp", ".xls", ".xlsx", ".ods"}
AUDIO = {".mp3", ".mpga", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac",
         ".aiff", ".aif", ".wma"}
VIDEO = {".mp4", ".m4v", ".mov", ".webm", ".mpeg", ".mpg", ".avi", ".mkv", ".wmv", ".ogv"}
IMAGES = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".avif",
          ".tif", ".tiff", ".heic", ".heif"}
SIGNED_PATH = re.compile(
    r"/storage/v1/object/sign/note-stream-materials/[a-f0-9-]{36}/[a-f0-9-]{36}/[^/\\]+"
)
MAX_INPUT = 50 * 1024 * 1024
MAX_OUTPUT = 80 * 1024 * 1024
SLOTS = BoundedSemaphore(2)


class PreviewRequest(BaseModel):
    signed_url: str = Field(max_length=4096)


def source_suffix(url):
    origin = os.environ.get("SUPABASE_URL")
    if not origin:
        raise HTTPException(503, "Preview storage is unavailable.")
    try:
        configured = urlsplit(origin)
        source = urlsplit(url)
        path = unquote(source.path)
    except ValueError as exc:
        raise HTTPException(400, "Invalid preview source.") from exc
    if ((source.scheme, source.netloc) != (configured.scheme, configured.netloc)
            or not SIGNED_PATH.fullmatch(path) or not source.query.startswith("token=")):
        raise HTTPException(400, "Invalid preview source.")
    return Path(path).suffix.lower()


def download_source(url, target):
    try:
        with httpx.stream("GET", url, timeout=10, follow_redirects=False) as response:
            response.raise_for_status()
            size = 0
            deadline = monotonic() + 30
            with target.open("wb") as output:
                for chunk in response.iter_bytes(65536):
                    if monotonic() > deadline:
                        raise HTTPException(504, "Downloading the original file timed out.")
                    size += len(chunk)
                    if size > MAX_INPUT:
                        raise HTTPException(413, "The file exceeds the preview limit.")
                    output.write(chunk)
    except httpx.HTTPError as exc:
        raise HTTPException(422, "The original file could not be opened.") from exc


def conversion(source):
    if source.suffix in OFFICE:
        profile = source.parent / "office-profile" / "user"
        profile.mkdir(parents=True)
        (profile / "registrymodifications.xcu").write_text(
            '<oor:items xmlns:oor="http://openoffice.org/2001/registry">'
            '<item oor:path="/org.openoffice.Office.Common/Security/Scripting">'
            '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>'
            '</item></oor:items>', encoding="utf-8",
        )
        return ("pdf", "application/pdf", [
            "libreoffice", "-env:UserInstallation=file:///work/office-profile", "--headless",
            "--convert-to", "pdf", "--outdir", "/work", f"/work/{source.name}",
        ])

    command = [
        "ffmpeg", "-nostdin", "-v", "error", "-max_alloc", "134217728",
        "-protocol_whitelist", "file,pipe", "-threads", "2", "-i", f"/work/{source.name}",
    ]
    if source.suffix in AUDIO:
        extension, mime = "mp3", "audio/mpeg"
        options = ["-map", "0:a:0", "-c:a", "libmp3lame", "-b:a", "128k"]
    elif source.suffix in VIDEO:
        extension, mime = "mp4", "video/mp4"
        options = ["-map", "0:V:0", "-map", "0:a:0?", "-vf",
                   "scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
                   "-c:a", "aac", "-movflags", "+faststart"]
    else:
        extension, mime = "png", "image/png"
        options = ["-map", "0:v:0", "-frames:v", "1"]
    return extension, mime, command + options + [
        "-map_metadata", "-1", "-threads", "2", "-fs", str(MAX_OUTPUT), f"/work/preview.{extension}",
    ]


def run_conversion(source):
    extension, mime, command = conversion(source)
    # Expose the input, output directory, and system libraries to the converter.
    sandbox = [
        "prlimit", f"--fsize={MAX_OUTPUT}:{MAX_OUTPUT}", "--",
        "bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv",
        "--setenv", "PATH", "/usr/bin:/bin", "--setenv", "HOME", "/tmp",
        "--ro-bind", "/usr", "/usr", "--ro-bind-try", "/bin", "/bin",
        "--ro-bind-try", "/lib", "/lib", "--ro-bind-try", "/lib64", "/lib64",
        "--ro-bind-try", "/etc/fonts", "/etc/fonts",
        "--ro-bind-try", "/etc/libreoffice", "/etc/libreoffice",
        "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache",
        "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp",
        "--bind", str(source.parent), "/work", "--chdir", "/work", "--",
    ]
    output = source.parent / ("source.pdf" if extension == "pdf" else f"preview.{extension}")
    try:
        subprocess.run(sandbox + command, check=True, timeout=120, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL)
    except (subprocess.SubprocessError, OSError) as exc:
        raise HTTPException(422, "The preview could not be converted.") from exc
    if not output.is_file() or not 0 < output.stat().st_size < MAX_OUTPUT:
        raise HTTPException(422, "The preview is unavailable or exceeds the preview limit.")
    return output, mime


@router.post("/api/material-preview")
def material_preview(request: PreviewRequest):
    suffix = source_suffix(request.signed_url)
    if suffix not in OFFICE | AUDIO | VIDEO | IMAGES:
        raise HTTPException(415, "This format has no converted preview.")
    if not SLOTS.acquire(blocking=False):
        raise HTTPException(503, "The preview service is busy. Try again shortly.")
    temporary = None
    try:
        temporary = TemporaryDirectory()
        source = Path(temporary.name) / f"source{suffix}"
        download_source(request.signed_url, source)
        output, mime = run_conversion(source)
        return FileResponse(output, media_type=mime, headers={
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        }, background=BackgroundTask(temporary.cleanup))
    except BaseException:
        if temporary is not None:
            temporary.cleanup()
        raise
    finally:
        SLOTS.release()
