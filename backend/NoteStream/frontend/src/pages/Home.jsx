import "./Home.css";

export default function Home({ workspace, folder, materials, onRename, onToggleImportance, onRefresh, busy }) {
    return (
        <section className="workspace-page">
            <h1>{folder?.name ?? workspace.name}</h1>
            <form className="workspace-name-form" onSubmit={onRename}>
                <label htmlFor="workspace-name">Workspace name</label>
                <input key={workspace.name} id="workspace-name" name="name"
                    defaultValue={workspace.name} required maxLength={200} />
                <button type="submit" disabled={busy}>Save name</button>
            </form>
            <h2>Materials</h2>
            {materials.length === 0 && <p>No processed materials in this folder yet.</p>}
            {materials.map(material => (
                <article key={material.id}>
                    <h3>{material.name}</h3>
                    <p>{material.kind}{material.is_important ? " / Important" : ""}</p>
                    <button type="button" disabled={busy} onClick={() => onToggleImportance(material)}>
                        {material.is_important ? "Remove importance" : "Mark important"}
                    </button>
                </article>
            ))}
            <button type="button" disabled={busy} onClick={onRefresh}>Refresh</button>
        </section>
    );
}
