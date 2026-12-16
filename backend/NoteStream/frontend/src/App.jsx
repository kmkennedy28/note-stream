import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { loadWorkspace, result, supabase } from "./supabase.js";
import TopNavBar from "./components/TopNavBar";
import SideBar from "./components/SideBar";
import Search from "./pages/Search";
import UploadMaterials from "./pages/UploadMaterials";
import Home from "./pages/Home";
import Login from "./pages/Login";
import "./App.css";

function Workspace({ user }) {
  const navigate = useNavigate()
  const [data, setData] = useState(undefined)
  const [loading, setLoading] = useState(true)
  const pending = useRef(false)
  const noticeId = useRef(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [folder, setFolder] = useState(null)
  const [search, setSearch] = useState(null)
  const [searching, setSearching] = useState(false)
  const [sidebar, setSidebar] = useState(true)
  const { pathname } = useLocation()

  useEffect(() => {
    let active = true
    loadWorkspace(user.id).then(value => { if (active) setData(value) })
      .catch(err => { if (active) setNotice({ id: ++noticeId.current, text: err.message, type: "error" }) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user.id])

  const dismissNotice = useCallback(() => setNotice(null), [])

  function showNotice(text, type = "success") {
    setNotice({ id: ++noticeId.current, text, type })
  }

  async function run(action) {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    setNotice(null)
    try {
      await action()
      return true
    } catch (err) {
      showNotice(err.message, "error")
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function selectFolder(id) { setFolder(id); setSearch(null) }

  async function refreshWorkspace() {
    const workspaceData = await loadWorkspace(user.id)
    setData(workspaceData)
    setFolder(id => workspaceData.folders.some(item => item.id === id) ? id : null)
    setSearch(null)
  }

  async function finishUpload(destinationId, shouldNavigate) {
    const workspaceData = await loadWorkspace(user.id)
    setData(workspaceData)
    setFolder(destinationId)
    setSearch(null)
    if (shouldNavigate) navigate('/home')
  }

  async function createFolder(event) {
    event.preventDefault()
    const form = event.currentTarget
    const name = new FormData(form).get('name').trim()
    if (!name) return
    const parentId = new FormData(form).get('parent_id') || null
    return run(async () => {
      const created = await result(supabase.from('folders').insert({ owner_id: user.id, workspace_id: data.workspace.id, parent_id: parentId, name }).select('id, name, parent_id').single())
      setData(previous => ({ ...previous, folders: [...previous.folders, created].sort((a, b) => a.name.localeCompare(b.name)) }))
      form.reset()
      selectFolder(created.id)
      showNotice('Folder saved.')
    })
  }

  async function renameWorkspace(event) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name').trim()
    if (!name) return false
    return run(async () => {
      const workspace = await result(supabase.from('workspaces').update({ name }).eq('id', data.workspace.id).eq('owner_id', user.id).select('id, name').single())
      setData(previous => ({ ...previous, workspace }))
      showNotice('Workspace saved.')
    })
  }

  async function renameFolder(event, currentFolder) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name').trim()
    if (!name) return false
    return run(async () => {
      const updated = await result(supabase.from('folders')
        .update({ name })
        .eq('id', currentFolder.id)
        .eq('owner_id', user.id)
        .select('id, name, parent_id, is_default')
        .single())
      setData(previous => ({
        ...previous,
        folders: previous.folders.map(item => item.id === updated.id ? updated : item)
          .sort((a, b) => a.name.localeCompare(b.name)),
      }))
      showNotice('Folder renamed.')
    })
  }

  async function deleteFolder(currentFolder) {
    return run(async () => {
      await result(supabase.from('folders')
        .delete()
        .eq('id', currentFolder.id)
        .eq('owner_id', user.id))
      const workspaceData = await loadWorkspace(user.id)
      setData(workspaceData)
      setFolder(currentFolder.parent_id)
      setSearch(null)
      showNotice('Folder deleted.')
    })
  }

  function toggleImportance(material) {
    return run(async () => {
      const updated = await result(supabase.from('materials')
        .update({ is_important: !material.is_important })
        .eq('id', material.id)
        .eq('owner_id', user.id)
        .select('id, is_important')
        .single())
      setData(previous => ({
        ...previous,
        materials: previous.materials.map(item => item.id === updated.id ? { ...item, ...updated } : item),
      }))
    })
  }

  async function searchMaterials(event) {
    event.preventDefault()
    const query = new FormData(event.currentTarget).get('query').trim()
    if (!query) { setSearch(null); return }
    await run(async () => {
      let matches
      let mode = 'keyword'
      if (import.meta.env.VITE_HYBRID_SEARCH_ENABLED === 'true') {
        setSearching(true)
        setSearch(null)
        try {
          const response = await result(supabase.functions.invoke('hybrid-search', {
            body: { query, folderId: null, requestId: crypto.randomUUID() },
          }))
          matches = response.results
          mode = response.mode
        } finally {
          setSearching(false)
        }
      } else {
        await result(supabase.from('search_history').insert({ owner_id: user.id, query, mode: 'keyword', folder_id: null }))
        matches = await result(supabase.rpc('search_materials_keyword', { p_query: query, p_folder_id: null, p_limit: 20 }))
      }
      const literalMatches = await result(supabase.rpc('search_materials_literal', { p_query: query, p_limit: 20 }))
      const nameMatches = await result(supabase.rpc('search_material_names_keyword', { p_query: query, p_limit: 20 }))
      const materialIds = new Set()
      const combinedMatches = [...literalMatches, ...matches, ...nameMatches]
        .filter(match => {
          if (materialIds.has(match.material_id)) return false
          materialIds.add(match.material_id)
          return true
        })
      setSearch({
        query,
        matches: combinedMatches.slice(0, 20),
        mode,
      })
    })
  }

  const selectedFolder = data?.folders.find(item => item.id === folder)

  return (
    <div className="app-layout">
      <TopNavBar
        isSidebarOpen={sidebar}
        onSidebarToggle={() => setSidebar(open => !open)}
        onSignOut={() => run(() => result(supabase.auth.signOut()))}
        onRename={renameWorkspace}
        workspaceName={data?.workspace?.name}
        title={pathname === '/home'
          ? selectedFolder?.name ?? data?.workspace?.name
          : undefined}
        notification={notice}
        onNotificationDismiss={dismissNotice}
        busy={busy}
        email={user.email}
      />
      <div className="app-body">
        <SideBar isOpen={sidebar} workspace={data?.workspace} folders={data?.folders}
          selectedFolder={folder} onSelect={selectFolder} onCreate={createFolder} busy={busy} />
        <main className="app-main">
          {loading && <p role="status">Loading workspace...</p>}
          {!loading && !data && pathname !== '/upload-materials' &&
            <button disabled={busy} onClick={() => run(refreshWorkspace)}>Retry loading workspace</button>}
          <Routes>
            <Route path="/" element={<Navigate to="/home" replace />} />
            <Route path="/home" element={
              <>
                {data && <Home
                  materials={data.materials.filter(material => !folder || material.folder_id === folder)}
                  onToggleImportance={toggleImportance}
                  selectedFolder={selectedFolder}
                  onRenameFolder={renameFolder}
                  onDeleteFolder={deleteFolder}
                  onRefresh={() => run(refreshWorkspace)}
                  busy={busy}
                />}
              </>
            } />
            <Route path="/search" element={<Search onSearch={searchMaterials} search={search}
              onClear={() => setSearch(null)} loading={searching} materials={data?.materials ?? []} disabled={busy || !data} />} />
            <Route path="/upload-materials" element={<UploadMaterials
              workspace={data?.workspace}
              folders={data?.folders ?? []}
              selectedFolder={folder}
              onSelectFolder={selectFolder}
              onUploadComplete={finishUpload}
              disabled={busy || loading || !data}
            />} />
            <Route path="*" element={<Navigate to="/home" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

export default function App() {
  const authPending = useRef(false)
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.auth.getSession().then(({ data, error: authError }) => {
      if (!active) return
      if (authError) setError(authError.message)
      setSession(data.session)
      setLoading(false)
    }).catch(err => { if (active) { setError(err.message); setLoading(false) } })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) { setSession(nextSession); setLoading(false) }
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  async function authenticate(event, signup) {
    event.preventDefault()
    if (!supabase || authPending.current) return
    authPending.current = true
    const fields = new FormData(event.currentTarget)
    setBusy(true); setError(''); setMessage('')
    try {
      const credentials = { email: fields.get('email').trim(), password: fields.get('password') }
      if (signup) {
        const { data, error: authError } = await supabase.auth.signUp(credentials)
        if (authError) throw authError
        if (!data.session) setMessage('Check your email to confirm your account, then sign in.')
      } else {
        await result(supabase.auth.signInWithPassword(credentials))
      }
    } catch (err) { setError(err.message) } finally { authPending.current = false; setBusy(false) }
  }

  if (loading) return <main role="status">Loading account...</main>
  if (session) return <Workspace key={session.user.id} user={session.user} />

  return <Login onSubmit={authenticate} busy={busy} error={error} message={message} configured={Boolean(supabase)} />
}
