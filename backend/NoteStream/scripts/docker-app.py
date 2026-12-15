"""Serve the built frontend and the existing API on the same origin."""

import os
from pathlib import Path

from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from main import app

root = Path(__file__).resolve().parent
static = root / "static"
os.environ.setdefault("SUPABASE_URL", (root / "supabase-url").read_text(encoding="utf-8"))


@app.get("/", include_in_schema=False)
@app.get("/home", include_in_schema=False)
@app.get("/search", include_in_schema=False)
@app.get("/upload-materials", include_in_schema=False)
def frontend():
    return FileResponse(static / "index.html")


app.mount("/", StaticFiles(directory=static), name="frontend")
