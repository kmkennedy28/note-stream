import { createClient } from '@supabase/supabase-js'

import config from '../supabase.config.json'

const url = import.meta.env.VITE_SUPABASE_URL || config.url
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || config.publishableKey
export const supabase = url && key ? createClient(url, key) : null

export async function result(request) {
  const { data, error } = await request
  if (error) throw error
  return data
}

async function allRows(createQuery) {
  const rows = []
  let lastId
  while (true) {
    let query = createQuery().order('id').limit(500)
    if (lastId) query = query.gt('id', lastId)
    const page = await result(query)
    if (page.length === 0) return rows
    rows.push(...page)
    lastId = page.at(-1).id
  }
}

export async function loadWorkspace(user) {
  const workspaceQuery = () => supabase.from('workspaces').select('id, name').eq('owner_id', user)
  let workspace = await result(workspaceQuery().maybeSingle())
  if (!workspace) {
    // The user ID supplies a unique default username without another signup step.
    await result(supabase.rpc('initialize_account', { p_username: user, p_display_name: null }))
    workspace = await result(workspaceQuery().single())
  }
  const [folders, materials] = await Promise.all([
    allRows(() => supabase.from('folders').select('id, name, parent_id, is_default').eq('owner_id', user).eq('workspace_id', workspace.id)),
    allRows(() => supabase.from('materials').select('id, name, kind, folder_id, is_important, created_at, status, processing_error, storage_bucket, storage_path').eq('owner_id', user)),
  ])
  folders.sort((a, b) => a.name.localeCompare(b.name))
  materials.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  return { workspace, folders, materials }
}
