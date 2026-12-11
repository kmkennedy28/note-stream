import { useEffect, useRef, useState } from "react";
import { result, supabase } from "../supabase.js";
import { isMediaKind, transcribeMedia } from "../transcription.js";

const MEDIA_ACTIONS = [
    ["transcribe", "Transcribe"],
    ["translate", "Translate to English"],
];
const DOCUMENT_ACTIONS = [["narrate", "Read aloud"]];
const ACTIVE = new Set(["queued", "running"]);
const TRANSCRIPTION_STATUS = { queued: "Pending", running: "Processing", ready: "Completed", failed: "Failed" };

export default function MaterialConversions({ material }) {
    const [jobs, setJobs] = useState([]);
    const [loaded, setLoaded] = useState(false);
    const [pending, setPending] = useState(null);
    const [error, setError] = useState("");
    const [audioUrl, setAudioUrl] = useState("");
    const attempted = useRef(false);
    const transcription = jobs.find(job => job.action === "transcribe");
    const [checkedAt, setCheckedAt] = useState(0);
    const [startError, setStartError] = useState("");
    const active = jobs.some(job => ACTIVE.has(job.status));
    const actions = isMediaKind(material.kind) ? MEDIA_ACTIONS : DOCUMENT_ACTIONS;

    useEffect(() => {
        let cancelled = false;
        async function refresh() {
            try {
                const rows = await result(supabase.from("material_conversions")
                    .select("action, status, error, output_text, audio_path, lease_expires").eq("material_id", material.id));
                if (!cancelled) {
                    setJobs(rows);
                    setLoaded(true);
                    setCheckedAt(Date.now());
                    setError("");
                    if (rows.some(job => job.action === "transcribe" && job.status === "queued") && !attempted.current) {
                        attempted.current = true;
                        void transcribeMedia(material.id).catch(() => {
                            setStartError("Could not start transcription. Try again.");
                        });
                    }
                }
            } catch {
                if (!cancelled) setError("Conversion status is unavailable.");
            }
        }
        if (material.status === "ready") void refresh();
        const interval = material.status === "ready" && (active || pending) ? setInterval(refresh, 2500) : undefined;
        const stopPolling = setTimeout(() => clearInterval(interval), 10 * 60 * 1000);
        return () => {
            clearTimeout(stopPolling);
            cancelled = true;
            clearInterval(interval);
        };
    }, [material.id, material.status, active, pending]);

    if (material.status !== "ready") return null;

    async function enqueue(action) {
        setPending(action);
        setError("");
        try {
            if (action === "transcribe") {
                attempted.current = true;
                setStartError("");
                await transcribeMedia(material.id, true);
                return;
            }
            const response = await result(supabase.rpc("enqueue_material_conversion", {
                p_material_id: material.id, p_action: action,
            }));
            const job = Array.isArray(response) ? response[0] : response;
            if (!job) throw new Error("The conversion was not queued.");
            setJobs(current => [...current.filter(item => item.action !== action), job]);
        } catch (failure) {
            if (action === "transcribe") setStartError("Could not complete the transcription request. Check its status and retry.");
            else setError(failure.message);
        } finally {
            setPending(null);
        }
    }

    async function loadAudio(path) {
        setPending("play");
        setError("");
        try {
            const data = await result(supabase.storage.from("note-stream-narration").createSignedUrl(path, 3600));
            setAudioUrl(data.signedUrl);
        } catch {
            setError("Narration could not be loaded. Try again.");
        } finally {
            setPending(null);
        }
    }

    return <div>
        {!isMediaKind(material.kind) && <p>Read-aloud sends document text to OpenAI.</p>}
        {actions.map(([action, label]) => {
            const job = jobs.find(item => item.action === action);
            const isTranscription = action === "transcribe";
            const abandoned = isTranscription && job?.status === "running"
                && !!job.lease_expires && Date.parse(job.lease_expires) <= checkedAt;
            const activeJob = ACTIVE.has(job?.status) && !abandoned
                && !(isTranscription && job.status === "queued" && startError);
            return <div key={action}>
                {job?.status !== "ready" && (!isTranscription || !activeJob) && <button type="button"
                    disabled={!loaded || pending !== null || activeJob || (action === "translate" && transcription?.status !== "ready")}
                    onClick={() => enqueue(action)}>
                    {job?.status === "failed" || abandoned || (isTranscription && startError) ? `Retry ${label.toLowerCase()}` : label}
                </button>}
                {isTranscription && job?.status === "running" && !job.lease_expires && <button type="button"
                    disabled={pending !== null} onClick={() => enqueue(action)}>Check transcription status</button>}
                {isTranscription && job && <p role="status">
                    Transcription · {abandoned ? "Interrupted" : TRANSCRIPTION_STATUS[job.status]}
                </p>}
                {!isTranscription && ACTIVE.has(job?.status) && <p role="status">{label} · {job.status}</p>}
                {isTranscription && startError && (!job || ACTIVE.has(job.status)) && <p role="alert">{startError}</p>}
                {job?.status === "failed" && <p role="alert">{job.error}</p>}
                {job?.status === "ready" && job.output_text && <details>
                    <summary>{action === "transcribe" ? "Original transcript" : "English translation"}</summary>
                    <p style={{ whiteSpace: "pre-wrap" }}>{job.output_text}</p>
                </details>}
                {job?.status === "ready" && job.audio_path && <div>
                    <p>AI-generated narration</p>
                    <button type="button" disabled={pending !== null} onClick={() => loadAudio(job.audio_path)}>
                        Load narration
                    </button>
                    {audioUrl && <audio controls src={audioUrl} aria-label="AI-generated narration" />}
                </div>}
            </div>;
        })}
        {error && <p role="alert">{error}</p>}
    </div>;
}
