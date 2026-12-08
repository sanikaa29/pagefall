/**
 * vibe-search: turns a search like "foggy Victorian mystery" into the
 * closest passages.
 *
 * 1. Embeds the query with gte-small, the model built into Supabase Edge
 *    Functions (Supabase.ai). It's the same model the pipeline used for every
 *    passage (pipeline/embed_passages.py), with the same settings (mean
 *    pooling, normalised), so the query lands in the same space as the books.
 *    Two tweaks that make short queries work much better (tested in the
 *    pipeline): the query is wrapped as "A scene from a classic novel: …",
 *    and it's centred like the passages (minus the average passage vector,
 *    embedding_mean.json, written by embed_passages.py).
 * 2. Calls search_passages() in the database (HNSW index, nearest passages,
 *    no endings, at most 2 per book), as the signed-in reader.
 *
 * Free: Edge Functions and the built-in model are part of Supabase's free
 * plan (500,000 calls a month); no AI service, no API key.
 *
 * Request:  POST { "query": "foggy Victorian mystery", "limit": 12, "genres": ["Mystery"] }
 * Response: { "results": [{ "id": "2852-0071", "similarity": 0.83 }, ...] }
 *
 * Deploy: npx supabase functions deploy vibe-search --no-verify-jwt
 * (the function checks the caller's session itself, which works with both
 * old and new Supabase keys).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import mean from './embedding_mean.json' with { type: 'json' };

// Loaded once per function instance, then reused for every request.
const model = new Supabase.ai.Session('gte-small');

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  // Only readers with a session (every app user has one, guest or email).
  const auth = req.headers.get('Authorization') ?? '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: user } = await db.auth.getUser(auth.replace(/^Bearer /, ''));
  if (!user?.user) return reply(401, { error: 'Sign in first' });

  let body: { query?: string; limit?: number; genres?: string[] | null };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Send JSON' });
  }
  const query = (body.query ?? '').trim().slice(0, 200);
  if (query.length < 2) return reply(400, { error: 'Type a few words' });
  const limit = Math.min(Math.max(body.limit ?? 12, 1), 30);

  const raw = (await model.run(`A scene from a classic novel: ${query}.`, { mean_pool: true, normalize: true })) as number[];
  // Centre (subtract the average passage vector) and make it length 1 again.
  const centred = raw.map((x, i) => x - (mean as number[])[i]);
  const length = Math.hypot(...centred);
  const embedding = centred.map((x) => x / length);

  const { data, error } = await db.rpc('search_passages', {
    query_embedding: JSON.stringify(embedding),
    match_count: limit,
    p_genres: body.genres?.length ? body.genres : null,
  });
  if (error) return reply(500, { error: error.message });
  return reply(200, { results: data });
});
