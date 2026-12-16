# Note_Stream_Backend

A project created with FastAPI CLI.

## Quick Start

### Start the development server

Follow [local setup](../SETUP.md) to start the app and workers together.
For the API alone, set `SUPABASE_URL` and run the following from this directory.

```bash
uv run --frozen fastapi dev main.py
```

Visit http://localhost:8000/docs or check http://localhost:8000/api/health.

### Deploy to FastAPI Cloud

Sign up and log in at https://fastapicloud.com, then deploy with:

```bash
uv run fastapi deploy
```

## Project Structure

- `main.py` - Your FastAPI application
- `pyproject.toml` - Project dependencies

## Learn More

- [FastAPI Documentation](https://fastapi.tiangolo.com)
- [FastAPI Cloud](https://fastapicloud.com)

## In-app file previews

The workspace and search results open the same viewer. PDFs, text, images, and
browser-compatible audio and video load directly from private Storage. HTML
and other text formats display as source. Office files open as read-only PDF
previews. When the browser cannot decode a supported media file, FastAPI can
convert it to MP3, H.264/AAC MP4, or PNG. The viewer can download the original.

Apply the material previews migration before uploading the expanded formats.
Set `SUPABASE_URL` for FastAPI. In production, route
`/api/material-preview` on the frontend origin to FastAPI. The local launcher
configures the Vite proxy automatically.

Install Bubblewrap, util-linux, LibreOffice Writer, Impress and Calc, and FFmpeg with
H.264, AAC, MP3 and the input decoders needed by your users. HEIC support depends
on the FFmpeg build. The converter runs in isolated Linux user and network
namespaces and needs a host that permits them. Use bounded CPU, memory and
temporary disk for the FastAPI process. The conversion endpoint accepts only
signed links from the configured private NoteStream bucket.
