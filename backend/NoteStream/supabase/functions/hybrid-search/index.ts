import { createClient } from "npm:@supabase/supabase-js@2.119.0";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
import { embed } from "../_shared/search_embedding.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: object, status = 200) => Response.json(body, { status, headers });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const authorization = request.headers.get("Authorization");
  const jwt = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!authorization || !jwt) return json({ error: "Sign in to search." }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error } = await db.auth.getUser(jwt);
  if (error || !user) return json({ error: "Sign in to search." }, 401);
  // A bounded stream also handles requests without Content-Length.
  const reader = request.body?.getReader();
  let payload = "";
  let bytes = 0;
  const decoder = new TextDecoder();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 8192) {
        await reader.cancel();
        return json({ error: "Search request is too large." }, 413);
      }
      payload += decoder.decode(value, { stream: true });
    }
    payload += decoder.decode();
  }
  let input;
  try { input = JSON.parse(payload); } catch { return json({ error: "Invalid search request." }, 400); }
  const query = typeof input?.query === "string" ? input.query.normalize("NFC").trim().replace(/\s+/gu, " ") : "";
  const folder = input?.folderId ?? null;
  const id = input?.requestId;
  if (!query || Array.from(query).length > 512 || query.includes("\0") ||
      typeof id !== "string" || !UUID.test(id) ||
      (folder !== null && (typeof folder !== "string" || !UUID.test(folder)))) {
    return json({ error: "Invalid search request." }, 400);
  }
  const { error: accepted } = await db.rpc("begin_hybrid_search", { p_query: query, p_folder: folder, p_request: id });
  if (accepted) return json({ error: "Search request could not be accepted." },
    accepted.code === "42501" ? 403 : accepted.code === "23505" ? 409 : 400);
  let vector: number[] | null = null;
  // UTF-8 byte length is a conservative bound for this WordPiece tokenizer.
  if (new TextEncoder().encode(query).length <= 478) {
    try { vector = await embed(query); } catch { /* Continue with keyword retrieval. */ }
  }
  const search = (embedding: number[] | null) => db.rpc("search_materials_hybrid", {
    p_query: query, p_folder: folder, p_embedding: embedding ? JSON.stringify(embedding) : null,
  });
  let result = await search(vector);
  if (result.error && vector) result = await search(null);
  const { error: historyError } = await db.rpc("finish_hybrid_search", {
    p_request: id, p_mode: result.data?.mode ?? "keyword", p_count: result.data?.results.length ?? null,
  });
  if (result.error || historyError) return json({ error: "Search is temporarily unavailable." }, 503);
  return json(result.data);
});
