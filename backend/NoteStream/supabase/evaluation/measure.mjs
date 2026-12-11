import fs from 'node:fs/promises'

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SEARCH_EVAL_USER_TOKEN, SUPABASE_SERVICE_ROLE_KEY } = process.env
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !SEARCH_EVAL_USER_TOKEN) {
  throw new Error('Set the staging URL, publishable key, and evaluation account access token.')
}
const cases = JSON.parse(await fs.readFile(new URL('queries.json', import.meta.url), 'utf8'))
const folder = process.env.SEARCH_EVAL_FOLDER ?? null
const headers = {
  apikey: SUPABASE_PUBLISHABLE_KEY,
  Authorization: `Bearer ${SEARCH_EVAL_USER_TOKEN}`,
  'Content-Type': 'application/json',
}

async function request(path, body, requestHeaders = headers) {
  const start = performance.now()
  const response = await fetch(SUPABASE_URL + path, { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(`${path} returned ${response.status}`)
  const data = await response.json()
  return { data, ms: performance.now() - start }
}

function evaluate(results, relevant) {
  const names = [...new Set(results.map(row => row.material_name))]
  const ranked = names.slice(0, 10).map(name => relevant[name] ?? 0)
  const ideal = Object.values(relevant).sort((a, b) => b - a)
  const gain = values => values.reduce((sum, score, index) => sum + (2 ** score - 1) / Math.log2(index + 2), 0)
  const first = ranked.findIndex(score => score > 0)
  return {
    recall10: ideal.length ? ranked.filter(Boolean).length / ideal.length : null,
    ndcg10: ideal.length ? gain(ranked) / gain(ideal.slice(0, 10)) : null,
    mrr10: ideal.length ? (first < 0 ? 0 : 1 / (first + 1)) : null,
    hit5: ideal.length ? Number(first >= 0 && first < 5) : null,
    noResultAccuracy: ideal.length ? null : Number(names.length === 0),
  }
}

const observations = { keyword: [], hybrid: [] }
if (SUPABASE_SERVICE_ROLE_KEY) observations.semantic = []
const cosineFloor = Number(process.env.SEARCH_EVAL_COSINE_FLOOR ?? '0.80')
for (const item of cases) {
  const keyword = await request('/rest/v1/rpc/search_materials_hybrid', {
    p_query: item.query, p_folder: folder, p_embedding: null,
  })
  const hybrid = await request('/functions/v1/hybrid-search', {
    query: item.query, folderId: folder, requestId: crypto.randomUUID(),
  })
  if (hybrid.data.mode !== 'hybrid') throw new Error('Hybrid inference was unavailable during evaluation.')
  if (observations.semantic) {
    const embedding = await request('/functions/v1/search-embed', { config: 'gte-small-v1', input: item.query }, {
      ...headers, apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    })
    const semantic = await request('/rest/v1/rpc/search_materials_semantic', {
      p_embedding: JSON.stringify(embedding.data.embedding), p_model: 'gte-small-v1', p_folder_id: folder, p_limit: 100,
    })
    const qualified = semantic.data.filter(row => row.relevance >= cosineFloor)
      .sort((a, b) => b.relevance - a.relevance || a.chunk_id.localeCompare(b.chunk_id))
    observations.semantic.push({ ...evaluate(qualified, item.relevant), ms: embedding.ms + semantic.ms })
  }
  observations.keyword.push({ ...evaluate(keyword.data.results, item.relevant), ms: keyword.ms })
  observations.hybrid.push({ ...evaluate(hybrid.data.results, item.relevant), ms: hybrid.ms })
}
for (const [mode, rows] of Object.entries(observations)) {
  const timing = rows.map(row => row.ms).sort((a, b) => a - b)
  const metrics = Object.fromEntries(Object.keys(rows[0]).filter(key => key !== 'ms').map(key => {
    const values = rows.map(row => row[key]).filter(value => value !== null)
    return [key, values.reduce((sum, value) => sum + value, 0) / values.length]
  }))
  console.log(JSON.stringify({ mode, queries: rows.length, ...metrics, httpP95Ms: timing[Math.ceil(.95 * rows.length) - 1] }))
}
