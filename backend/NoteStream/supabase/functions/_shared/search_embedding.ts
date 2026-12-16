export const CONFIG = "gte-small-v1";

interface EmbeddingSession {
  run(input: string, options: { mean_pool: boolean; normalize: boolean }): Promise<ArrayLike<number>>;
}

const runtime = globalThis as typeof globalThis & {
  Supabase?: { ai: { Session: new (model: string) => EmbeddingSession } };
};
let session: EmbeddingSession | undefined;

export async function embed(input: string) {
  const Session = runtime.Supabase?.ai.Session;
  if (!Session) throw new Error("embedding_runtime_unavailable");
  session ??= new Session("gte-small");
  const vector = Array.from(await session.run(input, { mean_pool: true, normalize: true }));
  if (vector.length !== 384 || !vector.every(Number.isFinite) ||
      Math.abs(Math.hypot(...vector) - 1) > 0.001) throw new Error("invalid_embedding");
  return vector;
}
