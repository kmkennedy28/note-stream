import { result, supabase } from "./supabase.js";

export const MEDIA_MAX_BYTES = 25_000_000;
export const isMediaKind = kind => kind === "audio" || kind === "video";
const requests = new Map();

export function transcribeMedia(materialId, retry = false) {
    if (requests.has(materialId)) return requests.get(materialId);
    const request = result(supabase.functions.invoke("transcribe-media", {
        body: { materialId, retry },
    })).finally(() => requests.delete(materialId));
    requests.set(materialId, request);
    return request;
}
