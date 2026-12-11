import { useEffect, useRef, useState } from "react";
import { result, supabase } from "../supabase.js";

export default function MaterialAudio({ material }) {
    const player = useRef(null);
    const [loading, setLoading] = useState(false);
    const [hasSource, setHasSource] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        const audio = player.current;
        return () => {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        };
    }, []);

    function showPlaybackError() {
        setHasSource(false);
        setError("This file could not be played. Try again or check whether your browser supports its format.");
    }

    async function playAudio() {
        setLoading(true);
        setError("");
        try {
            const { signedUrl } = await result(supabase.storage
                .from(material.storage_bucket).createSignedUrl(material.storage_path, 3600));
            const audio = player.current;
            if (!audio) return;
            audio.src = signedUrl;
            setHasSource(true);
            try {
                await audio.play();
            } catch (failure) {
                if (failure.name !== "NotAllowedError" && player.current === audio) {
                    showPlaybackError();
                }
            }
        } catch {
            if (player.current) setError("Audio could not be loaded. Try again.");
        } finally {
            if (player.current) setLoading(false);
        }
    }

    return <div>
        {(!hasSource || loading) && <button type="button" disabled={loading} onClick={playAudio}>
            {loading ? "Loading audio…" : error ? "Retry playback" : "Play audio"}
        </button>}
        <audio ref={player} controls hidden={!hasSource} preload="none"
            aria-label={`Audio for ${material.name}`} onError={showPlaybackError} />
        {error && <p role="alert">{error}</p>}
    </div>;
}
