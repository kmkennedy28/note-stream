import "./Home.css";
import MaterialTranscription from "../components/MaterialTranscription";
import { isMediaKind } from "../transcription.js";
import MaterialViewer from "../components/MaterialViewer";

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
            {materials.length === 0 && <p>No uploads in this folder yet.</p>}
            {materials.map(material => (
                <article key={material.id}>
                    <h3>{material.name}</h3>
                    <p>{material.kind}{material.is_important ? " / Important" : ""}</p>
                    <p role="status">
                        {material.status === "ready" && "Ready"}
                        {material.status === "processing" && "Uploaded; waiting for processing"}
                        {material.status === "uploading" && "Upload incomplete"}
                        {material.status === "failed" && (material.processing_error || "Upload failed")}
                    </p>
                    <button type="button" disabled={busy} onClick={() => onToggleImportance(material)}>
                        {material.is_important ? "Remove importance" : "Mark important"}
                    </button>
                    <MaterialViewer material={material} />
                    {isMediaKind(material.kind) &&
                        <MaterialTranscription material={material} />}
                </article>
            ))}
            <button type="button" disabled={busy} onClick={onRefresh}>Refresh</button>
        </section>
    );
}
