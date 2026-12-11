import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { retrieveTranscription, UUID, validProviderId, validWebhookSecret, WEBHOOK_HEADER } from "../_shared/assemblyai.ts";

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!validWebhookSecret(request.headers.get(WEBHOOK_HEADER), Deno.env.get("ASSEMBLYAI_WEBHOOK_SECRET"))) {
    return new Response(null, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const job = params.get("job");
  const attempt = params.get("attempt");
  const payload = await request.json().catch(() => null);
  if (!job || !UUID.test(job) || !attempt || !UUID.test(attempt) || !validProviderId(payload?.transcript_id)) {
    return new Response(null, { status: 400 });
  }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: current, error } = await db.from("material_conversions")
    .select("assemblyai_job_id").eq("id", job).eq("lease", attempt)
    .eq("action", "transcribe").eq("status", "running").maybeSingle();
  if (error) return new Response(null, { status: 503 });
  if (!current || (current.assemblyai_job_id && current.assemblyai_job_id !== payload.transcript_id)) {
    return new Response(null, { status: 204 });
  }
  const key = Deno.env.get("ASSEMBLYAI_API_KEY");
  if (!key) return new Response(null, { status: 503 });
  try {
    const result = await retrieveTranscription(payload.transcript_id, key);
    if (!result) return new Response(null, { status: 503 });
    const saved = await db.rpc("complete_searchable_transcription", {
      ...result, p_id: job, p_claim: attempt, p_provider_id: payload.transcript_id,
    });
    return new Response(null, { status: saved.error ? 503 : 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
});
