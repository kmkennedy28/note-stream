import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { ProviderError, retrieveTranscription, submitTranscription, UUID } from "../_shared/assemblyai.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: object, status = 200) => Response.json(body, { status, headers });
const MEDIA_EXTENSION = /\.(mp3|mpga|wav|m4a|aac|ogg|oga|opus|flac|aiff|aif|wma|mp4|m4v|mov|webm|mpeg|mpg|avi|mkv|wmv|ogv)$/i;

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const jwt = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!jwt) return json({ error: "Sign in to transcribe media." }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await db.auth.getUser(jwt);
  if (authError || !user) return json({ error: "Sign in to transcribe media." }, 401);
  const input = await request.json().catch(() => null);
  if (typeof input?.materialId !== "string" || !UUID.test(input.materialId)) {
    return json({ error: "A valid material ID is required." }, 400);
  }

  const { data, error } = await db.rpc("claim_assemblyai_transcription", {
    p_material_id: input.materialId, p_owner_id: user.id, p_retry: input.retry === true,
  });
  if (error) return json({ error: "Could not start transcription." }, 503);
  const job = data?.[0];
  if (!job) return json({ status: "unchanged" });

  const key = Deno.env.get("ASSEMBLYAI_API_KEY");
  const secret = Deno.env.get("ASSEMBLYAI_WEBHOOK_SECRET");
  const claim = { p_id: job.job_id, p_claim: job.claim_token };
  if (job.provider_id) {
    try {
      if (!key) return json({ error: "AssemblyAI is not configured." }, 503);
      const result = await retrieveTranscription(job.provider_id, key);
      if (!result) return json({ status: "processing" });
      const saved = await db.rpc("complete_searchable_transcription", {
        ...claim, ...result, p_provider_id: job.provider_id,
      });
      if (saved.error) return json({ error: "Could not save the transcript." }, 503);
      return json({ status: result.p_error ? "failed" : "completed" });
    } catch {
      return json({ error: "Could not check AssemblyAI. Try again shortly." }, 503);
    }
  }

  try {
    if (!key || !secret) throw new ProviderError("The project still needs its AssemblyAI secrets.");
    if (job.byte_size < 1 || job.byte_size > 25_000_000 || !MEDIA_EXTENSION.test(job.object_path)) {
      throw new ProviderError("Use a supported audio or video file of 25 MB or less.");
    }
    const { data: signed, error: signingError } = await db.storage
      .from(job.bucket).createSignedUrl(job.object_path, 3600);
    if (signingError || !signed) throw new ProviderError("The original media could not be opened.");
    const callback = new URL("/functions/v1/transcription-callback", url);
    callback.searchParams.set("job", job.job_id);
    callback.searchParams.set("attempt", job.claim_token);
    const providerId = await submitTranscription(signed.signedUrl, callback.href, secret, key);
    const registered = await db.rpc("register_assemblyai_transcription", { ...claim, p_provider_id: providerId });
    if (registered.error) return json({ error: "Submission was accepted. Waiting for the callback." }, 503);
    return json({ status: "processing" }, 202);
  } catch (failure) {
    // A timeout or server error can happen after the provider accepted the request.
    // Leave the lease available for a callback instead of immediately submitting again.
    if (!(failure instanceof ProviderError)) {
      return json({ error: "Submission could not be confirmed. Check its status before retrying." }, 503);
    }
    const saved = await db.rpc("complete_searchable_transcription", {
      ...claim, p_provider_id: null, p_text: null, p_chunks: null,
      p_error: failure.message, p_language: null, p_duration: null,
    });
    if (saved.error) return json({ error: "Could not record the transcription failure." }, 503);
    return json({ status: "failed" });
  }
});
