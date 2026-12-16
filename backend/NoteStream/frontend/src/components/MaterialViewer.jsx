import { useEffect, useId, useRef, useState } from "react";
import { canPreviewMaterial, materialFormat } from "../materialFormats.js";
import { result, supabase } from "../supabase.js";
import "./MaterialViewer.css";

const OFFICE = new Set(["word", "powerpoint", "spreadsheet"]);
const CONVERTED_IMAGES = new Set(["tif", "tiff", "heic", "heif"]);

function Preview({ material, match }) {
    const format = materialFormat(material.name);
    const { kind, extension, mime } = format ?? {};
    const [convert, setConvert] = useState(OFFICE.has(kind) || CONVERTED_IMAGES.has(extension));
    const [preview, setPreview] = useState(null);
    const [error, setError] = useState("");
    const [downloadError, setDownloadError] = useState("");
    const storage = supabase.storage.from(material.storage_bucket);

    useEffect(() => {
        if (!format) return;
        const controller = new AbortController();
        const { signal } = controller;
        let objectUrl;
        async function load() {
            const bucket = supabase.storage.from(material.storage_bucket);
            if (!convert && kind !== "audio" && kind !== "video") {
                const blob = await result(bucket.download(material.storage_path));
                if (signal.aborted) return;
                if (kind === "text") {
                    const bytes = await blob.arrayBuffer();
                    const header = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
                    const encoding = header[0] === 255 && header[1] === 254 ? "utf-16le"
                        : header[0] === 254 && header[1] === 255 ? "utf-16be" : "utf-8";
                    const text = new TextDecoder(encoding).decode(bytes);
                    if (!signal.aborted) setPreview({ text });
                    return;
                }
                if (kind === "pdf" && !(await blob.slice(0, 1024).text()).includes("%PDF-")) {
                    throw new Error("Invalid PDF");
                }
                if (signal.aborted) return;
                objectUrl = URL.createObjectURL(new Blob([blob], { type: mime }));
                setPreview({ url: objectUrl });
                return;
            }

            const { signedUrl } = await result(bucket.createSignedUrl(material.storage_path, convert ? 180 : 3600));
            if (signal.aborted) return;
            if (!convert) {
                setPreview({ url: signedUrl });
                return;
            }
            const response = await fetch("/api/material-preview", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ signed_url: signedUrl }),
                signal,
            });
            const expected = OFFICE.has(kind) ? "application/pdf"
                : kind === "video" ? "video/mp4" : kind === "audio" ? "audio/mpeg" : "image/png";
            if (!response.ok || response.headers.get("content-type") !== expected) {
                throw new Error("Conversion unavailable");
            }
            const blob = await response.blob();
            if (signal.aborted) return;
            objectUrl = URL.createObjectURL(blob);
            setPreview({ url: objectUrl });
        }
        load().catch(() => {
            if (!signal.aborted) setError("This preview could not be loaded. You can download the original file.");
        });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [material.storage_bucket, material.storage_path, convert, format, kind, mime]);

    function playbackError() {
        if (!convert && extension !== "svg") {
            setPreview(null);
            setConvert(true);
        } else {
            setError("This preview could not be displayed. You can download the original file.");
        }
    }

    async function download() {
        setDownloadError("");
        try {
            const { signedUrl } = await result(storage.createSignedUrl(material.storage_path, 120, {
                download: material.name,
            }));
            const link = document.createElement("a");
            link.href = signedUrl;
            link.click();
        } catch {
            setDownloadError("The original file could not be downloaded.");
        }
    }

    const start = Math.max(0, Number(match?.start_seconds) || 0);
    const mediaProps = {
        src: preview?.url,
        controls: true,
        preload: "metadata",
        onError: playbackError,
        onLoadedMetadata: event => {
            if (start > 0 && start < event.currentTarget.duration) event.currentTarget.currentTime = start;
        },
        "aria-label": material.name,
    };

    return <>
        {!format && <p>Preview is unavailable for this format.</p>}
        {error && <p role="alert">{error}</p>}
        {!error && format && !preview && <p role="status">{convert ? "Preparing preview…" : "Loading file…"}</p>}
        {!error && preview && (
            kind === "audio" ? <audio {...mediaProps} />
                : kind === "video" ? <video {...mediaProps} />
                    : kind === "image" ? <img src={preview.url} alt={material.name} onError={playbackError} />
                        : kind === "text" ? <pre tabIndex={0} aria-label={material.name}>{preview.text}</pre>
                            : <iframe title={material.name} src={`${preview.url}#page=${match?.page_number || match?.slide_number || 1}`} />
        )}
        <button type="button" onClick={download}>Download original</button>
        {downloadError && <p role="alert">{downloadError}</p>}
    </>;
}

export default function MaterialViewer({ material, match, label }) {
    const titleId = useId();
    const dialog = useRef(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (open) dialog.current.showModal();
    }, [open]);

    if (!canPreviewMaterial(material)) return null;

    const kind = materialFormat(material.name)?.kind;
    const buttonLabel = label ?? (kind === "audio" ? "Play audio" : kind === "video" ? "Play video" : "View file");
    const showOpenIcon = kind !== "audio" && kind !== "video";

    return <>
        <button
            type="button"
            className={showOpenIcon ? "search-btn material-open-trigger" : undefined}
            onClick={() => setOpen(true)}
            aria-label={showOpenIcon ? buttonLabel : undefined}
            title={showOpenIcon ? buttonLabel : undefined}
        >
            {showOpenIcon ? (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path
                        d="M13 3h8v8h-2V6.41l-9.29 9.3-1.42-1.42 9.3-9.29H13V3ZM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"
                        fill="currentColor"
                    />
                </svg>
            ) : buttonLabel}
        </button>
        <dialog ref={dialog} className="material-viewer" aria-labelledby={titleId} onClose={() => setOpen(false)}>
            <header>
                <h2 id={titleId}>{material.name}</h2>
                <form method="dialog"><button type="submit">Close</button></form>
            </header>
            {open && <Preview material={material} match={match} />}
        </dialog>
    </>;
}
