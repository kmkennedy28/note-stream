"""Serve the built frontend and the existing API on the same origin."""

import json
import os
from pathlib import Path

from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from main import app, main

root = Path(__file__).resolve().parent
static = root / "static"
config = json.loads((root / "supabase.config.json").read_text(encoding="utf-8"))
os.environ.setdefault("SUPABASE_URL", config["url"])

# Keep FastAPI's existing root response on /api/health inside the container.
root_route = next(route for route in app.routes if getattr(route, "endpoint", None) is main)
app.router.routes.remove(root_route)
app.add_api_route("/api/health", main, methods=["GET"])


@app.get("/", include_in_schema=False)
@app.get("/home", include_in_schema=False)
@app.get("/search", include_in_schema=False)
@app.get("/upload-materials", include_in_schema=False)
def frontend():
    return FileResponse(static / "index.html")


app.mount("/", StaticFiles(directory=static), name="frontend")
