import { useEffect, useState } from "react";
import { result, supabase } from "../supabase.js";

const ACTIVE = new Set(["queued", "running"]);
const TRANSCRIPTION_STATUS = { queued: "Pending", running: "Processing", ready: "Completed", failed: "Failed" };

export default function MaterialTranscription({ material }) {
    const [job, setJob] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    const [checkedAt, setCheckedAt] = useState(0);
    const [startError, setStartError] = useState("");
    const active = ACTIVE.has(job?.status);

    useEffect(() => {
        let cancelled = false;
        async function refresh() {
            try {
                const current = await result(supabase.from("material_conversions")
                    .select("status, error, output_text, lease_expires")
                    .eq("material_id", material.id).eq("action", "transcribe").maybeSingle());
                if (!cancelled) {
                    setJob(current);
                    setLoaded(true);
                    setCheckedAt(Date.now());
                    setError("");
                }
            } catch {
                if (!cancelled) setError("Transcription status is unavailable.");
            }
        }
        if (material.status === "ready") void refresh();
        const interval = material.status === "ready" && (active || pending) ? setInterval(refresh, 2500) : undefined;
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [material.id, material.status, active, pending]);

    if (material.status !== "ready") return null;

    async function requestTranscription() {
        setPending(true);
        setStartError("");
        try {
            await result(supabase.rpc("request_transcription", { p_material_id: material.id }));
        } catch {
            setStartError("Could not complete the transcription request. Check its status and retry.");
        } finally {
            setPending(false);
        }
    }

    const abandoned = job?.status === "running" && !!job.lease_expires
        && Date.parse(job.lease_expires) <= checkedAt;
    const activeJob = active && !abandoned && !(job.status === "queued" && startError);

    return <div>
        {job?.status !== "ready" && !activeJob && <button type="button"
            disabled={!loaded || pending} onClick={requestTranscription}>
            {job?.status === "failed" || abandoned || startError ? "Retry transcription" : "Transcribe"}
        </button>}
        {job?.status === "queued" &&
            <p>Waiting for the local transcription worker.</p>}
        {job && <p role="status">
            Transcription · {abandoned ? "Interrupted" : TRANSCRIPTION_STATUS[job.status]}
        </p>}
        {startError && (!job || active) && <p role="alert">{startError}</p>}
        {job?.status === "failed" && <p role="alert">{job.error}</p>}
        {job?.status === "ready" && job.output_text && <details>
            <summary>Original transcript</summary>
            <p style={{ whiteSpace: "pre-wrap" }}>{job.output_text}</p>
        </details>}
        {error && <p role="alert">{error}</p>}
    </div>;
}
