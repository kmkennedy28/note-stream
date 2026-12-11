# Note_Stream_Backend

A project created with FastAPI CLI.

## Quick Start

### Start the development server

```bash
uv run fastapi dev
```

Visit http://localhost:8000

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

## Material conversions

Apply the Supabase migrations in order. Start the worker separately from FastAPI
with `uv run python conversion_worker.py`. Set `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, and `OPENAI_API_KEY` in the worker environment.
The OpenAI project needs access to GPT-Transcribe, GPT-6.1 Terra, and
GPT-Realtime-2.1 mini.

Install FFmpeg with MP3 encoding support, LibreOffice Writer and Impress, and
util-linux in the Linux worker image. Enable unprivileged user and network
namespaces for Office conversion. Run the worker as a non-root user with
bounded CPU, memory, temporary disk, and process limits. Office conversion
fails if it cannot start in an isolated network namespace.

After deploying the worker in staging, use each conversion action on a
representative upload. Check queued and failed job counts in
`material_conversions` and worker logs for provider errors.

## In-app file previews

The workspace and search results open the same viewer. PDFs, text, images, and
browser-compatible audio and video load directly from private Storage. HTML
and other text formats display as source. Office files open as read-only PDF
previews. When the browser cannot decode a supported media file, FastAPI can
convert it to MP3, H.264/AAC MP4, or PNG. The viewer can download the original.

Apply the material previews migration before uploading the expanded formats,
and deploy the updated `transcribe-media` Edge Function for the expanded media
transcription allowlist. Set `SUPABASE_URL` for FastAPI. In production, route
`/api/material-preview` on the frontend origin to FastAPI. The local launcher
configures the Vite proxy automatically.

Install Bubblewrap, util-linux, LibreOffice Writer, Impress and Calc, and FFmpeg with
H.264, AAC, MP3 and the input decoders needed by your users. HEIC support depends
on the FFmpeg build. The converter runs in isolated Linux user and network
namespaces and needs a host that permits them. Use bounded CPU, memory and
temporary disk for the FastAPI process. The conversion endpoint accepts only
signed links from the configured private NoteStream bucket.
