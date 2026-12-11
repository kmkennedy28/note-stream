import assert from "node:assert/strict";
import { retrieveTranscription, submitTranscription, validWebhookSecret } from "./assemblyai.ts";

Deno.test("submits signed media with Universal-2 and authenticated webhook parameters", async () => {
  const media = "https://storage.example/signed/sample.mp4?token=test";
  const callback = "https://project.example/functions/v1/transcription-callback";
  assert.equal(await submitTranscription(media, callback, "secret", "key", async (url, options) => {
    assert.equal(url, "https://api.assemblyai.com/v2/transcript");
    assert.equal(options?.method, "POST");
    assert.equal(new Headers(options?.headers).get("Authorization"), "key");
    assert.deepEqual(JSON.parse(String(options?.body)), {
      audio_url: media,
      speech_models: ["universal-2"],
      language_detection: true,
      speaker_labels: true,
      webhook_url: callback,
      webhook_auth_header_name: "X-Webhook-Secret",
      webhook_auth_header_value: "secret",
    });
    return Response.json({ id: "provider-id", status: "queued" });
  }), "provider-id");
});

Deno.test("checks webhook authentication including absent and same-length wrong secrets", () => {
  assert.equal(validWebhookSecret("secret", "secret"), true);
  assert.equal(validWebhookSecret("SECRET", "secret"), false);
  assert.equal(validWebhookSecret(null, "secret"), false);
  assert.equal(validWebhookSecret("secret", undefined), false);
});

Deno.test("retrieves completed text and handles queued and failed provider jobs", async () => {
  const get = (status: string): typeof fetch => async (url, options) => {
    assert.equal(url, "https://api.assemblyai.com/v2/transcript/provider-id");
    assert.equal(options?.method, "GET");
    return Response.json({ id: "provider-id", status, text: " Demo ", language_code: "en", audio_duration: 2 });
  };
  assert.equal(await retrieveTranscription("provider-id", "key", get("processing")), null);
  assert.deepEqual(await retrieveTranscription("provider-id", "key", get("completed")), {
    p_segments: null, p_text: "Demo", p_chunks: ["Demo"], p_duration: 2, p_language: "en", p_error: null,
  });
  assert.match((await retrieveTranscription("provider-id", "key", get("error")))!.p_error!, /could not transcribe/);
});

Deno.test("handles rate limits and exhausted credits without exposing raw provider errors", async () => {
  const submit = (status: number, error: string) => submitTranscription(
    "https://media.example", "https://callback.example", "secret", "key",
    async () => Response.json({ error }, { status }),
  );
  await assert.rejects(submit(429, "wait"), /rate limit/);
  await assert.rejects(submit(402, "internal payment detail"), /free credits are exhausted/);
  await assert.rejects(submit(403, "Insufficient account balance"), /free credits are exhausted/);
});

Deno.test("keeps real provider timing in seconds", async () => {
  const transcript = await retrieveTranscription("provider-id", "key", async () =>
    Response.json({
      id: "provider-id", status: "completed", text: "Cell division.",
      utterances: [{ text: "Cell division.", start: 1250, end: 3850 }],
    }));
  assert.deepEqual(transcript?.p_segments, [{ text: "Cell division.", start: 1.25, end: 3.85 }]);
});
