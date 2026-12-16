import { CONFIG, embed } from "../_shared/search_embedding.ts";

async function isWorker(authorization: string) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (key && authorization === `Bearer ${key}`) return true;
  const token = authorization.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return false;
  try {
    const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/is_search_worker`, {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: { Authorization: authorization, apikey: token, "Content-Type": "application/json" },
      body: "{}",
    });
    return response.ok && await response.json() === true;
  } catch {
    return false;
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!await isWorker(request.headers.get("Authorization") ?? "")) {
    return new Response(null, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (body?.config !== CONFIG || typeof body.input !== "string" || !body.input.trim() ||
      new TextEncoder().encode(body.input).length > 16000) return new Response(null, { status: 400 });
  try {
    return Response.json({ embedding: await embed(body.input), config: CONFIG });
  } catch {
    return new Response(null, { status: 503 });
  }
});
