const ENDPOINT = "https://api.assemblyai.com/v2/transcript";
export const WEBHOOK_HEADER = "X-Webhook-Secret";
export const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PROVIDER_ID = /^[a-z0-9-]{1,100}$/i;
export const validProviderId = (id: unknown): id is string =>
  typeof id === "string" && PROVIDER_ID.test(id);

export class ProviderError extends Error {}

async function providerRequest(url: string, key: string, options: RequestInit, request: typeof fetch) {
  const response = await request(url, {
    ...options,
    headers: { Authorization: key, "Content-Type": "application/json" },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 402 || (response.status < 500 && typeof body?.error === "string" &&
        /credits?|payment|balance|billing/i.test(body.error))) {
      throw new ProviderError("AssemblyAI free credits are exhausted or billing access is unavailable.");
    }
    if (response.status === 429) throw new ProviderError("AssemblyAI’s rate limit was reached. Wait before retrying.");
    if (response.status === 401 || response.status === 403) {
      throw new ProviderError("AssemblyAI authentication failed. Check the project’s API key.");
    }
    if (response.status >= 500) throw new Error("AssemblyAI is temporarily unavailable.");
    throw new ProviderError("AssemblyAI rejected the transcription request.");
  }
  return response.json();
}

export async function submitTranscription(mediaUrl: string, callbackUrl: string, secret: string, key: string, request = fetch) {
  const result = await providerRequest(ENDPOINT, key, {
    method: "POST", signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      audio_url: mediaUrl,
      speech_models: ["universal-2"],
      language_detection: true,
      speaker_labels: true,
      webhook_url: callbackUrl,
      webhook_auth_header_name: WEBHOOK_HEADER,
      webhook_auth_header_value: secret,
    }),
  }, request);
  if (!validProviderId(result.id)) throw new Error("AssemblyAI returned no job ID.");
  return result.id;
}

export async function retrieveTranscription(id: string, key: string, request = fetch) {
  if (!validProviderId(id)) throw new Error("Invalid job ID.");
  const result = await providerRequest(`${ENDPOINT}/${id}`, key, {
    method: "GET", signal: AbortSignal.timeout(6_000),
  }, request);
  if (result.id !== id) throw new Error("AssemblyAI returned an unexpected job ID.");
  if (result.status === "queued" || result.status === "processing") return null;
  const text: string = typeof result.text === "string" ? result.text.replaceAll("\0", "").trim() : "";
  const error = result.status === "error"
    ? (/credits?|payment|balance|billing/i.test(String(result.error))
      ? "AssemblyAI free credits are exhausted or billing access is unavailable."
      : "AssemblyAI could not transcribe this file. Check its audio track and format.")
    : text ? null : "No speech was detected in this file.";
  if (result.status !== "completed" && result.status !== "error") throw new Error("Unknown transcription status.");
  const utterances = Array.isArray(result.utterances) ? result.utterances : [];
  const segments = utterances.flatMap((entry: { text?: unknown; start?: unknown; end?: unknown }) =>
    typeof entry?.text === "string" && typeof entry.start === "number" &&
      typeof entry.end === "number" && Number.isFinite(entry.end) &&
      entry.start >= 0 && entry.end >= entry.start
      ? [{ text: entry.text.replaceAll("\0", ""), start: entry.start / 1000, end: entry.end / 1000 }]
      : []);
  return {
    p_segments: !error && segments.length === utterances.length && segments.length ? segments : null,
    p_text: error ? null : text,
    p_chunks: error ? null : text.match(/.{1,1000}(?:\s|$)|.{1,1000}/gsu)?.map(part => part.trim()).filter(Boolean) ?? [],
    p_error: error,
    p_language: typeof result.language_code === "string" ? result.language_code.slice(0, 64) : null,
    p_duration: typeof result.audio_duration === "number" && Number.isFinite(result.audio_duration)
      && result.audio_duration >= 0 ? result.audio_duration : null,
  };
}

export function validWebhookSecret(actual: string | null, expected: string | undefined) {
  if (!expected || !actual || actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}
