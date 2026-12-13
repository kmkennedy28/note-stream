import { useEffect, useRef, useState } from "react";
import "./Home.css";
import MaterialTranscription from "../components/MaterialTranscription";
import { isMediaKind } from "../transcription.js";
import MaterialViewer from "../components/MaterialViewer";

export default function Home({
    materials, onToggleImportance, onRefresh, busy, selectedFolder, onRenameFolder, onDeleteFolder,
}) {
    const [folderMenuOpen, setFolderMenuOpen] = useState(false);
    const [renameOpen, setRenameOpen] = useState(false);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const folderMenuRef = useRef(null);

    useEffect(() => {
        if (!folderMenuOpen && !renameOpen && !deleteOpen) return undefined;
        function handlePointerDown(event) {
            if (folderMenuOpen && !folderMenuRef.current?.contains(event.target)) setFolderMenuOpen(false);
        }
        function handleKeyDown(event) {
            if (event.key === "Escape") {
                setFolderMenuOpen(false);
                setRenameOpen(false);
                setDeleteOpen(false);
            }
        }
        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [folderMenuOpen, renameOpen, deleteOpen]);

    async function submitRename(event) {
        const saved = await onRenameFolder(event, selectedFolder);
        if (saved) setRenameOpen(false);
    }

    async function deleteSelectedFolder() {
        const deleted = await onDeleteFolder(selectedFolder);
        if (deleted) setDeleteOpen(false);
    }

    return (
        <section className="workspace-page">
            <header className="files-header">
                <h2>Files</h2>
                <div className="files-header-actions">
                    {selectedFolder && !selectedFolder.is_default && (
                        <div className="account-menu" ref={folderMenuRef}>
                            <button
                                type="button"
                                className="search-btn"
                                onClick={() => setFolderMenuOpen(open => !open)}
                                aria-label={`Options for ${selectedFolder.name}`}
                                aria-haspopup="menu"
                                aria-expanded={folderMenuOpen}
                                aria-controls="folder-menu-options"
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <circle cx="12" cy="5" r="1.8" fill="currentColor" />
                                    <circle cx="12" cy="12" r="1.8" fill="currentColor" />
                                    <circle cx="12" cy="19" r="1.8" fill="currentColor" />
                                </svg>
                            </button>
                            {folderMenuOpen && (
                                <div className="account-menu-options" id="folder-menu-options" role="menu">
                                    <button type="button" role="menuitem"
                                        onClick={() => { setFolderMenuOpen(false); setRenameOpen(true); }}
                                        disabled={busy}>
                                        Rename folder
                                    </button>
                                    <button type="button" role="menuitem" className="folder-delete-option"
                                        onClick={() => { setFolderMenuOpen(false); setDeleteOpen(true); }}
                                        disabled={busy}>
                                        Delete folder
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                    <button type="button" className="search-btn refresh-button" disabled={busy}
                        onClick={onRefresh} aria-label="Refresh" title="Refresh">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M20.5 12a8.5 8.5 0 1 1-2.5-6l2 2M20 3v5h-5"
                                fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
                        </svg>
                    </button>
                </div>
            </header>
            {renameOpen && selectedFolder && (
                <div className="workspace-rename-backdrop">
                    <section className="workspace-rename-dialog" role="dialog" aria-modal="true"
                        aria-labelledby="folder-rename-title">
                        <h2 id="folder-rename-title">Rename folder</h2>
                        <form onSubmit={submitRename}>
                            <label htmlFor="folder-rename-name">Folder name</label>
                            <input key={selectedFolder.id} id="folder-rename-name" name="name"
                                defaultValue={selectedFolder.name} required maxLength={200} autoFocus />
                            <div className="workspace-rename-actions">
                                <button type="button" onClick={() => setRenameOpen(false)} disabled={busy}>Cancel</button>
                                <button type="submit" disabled={busy}>Save name</button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
            {deleteOpen && selectedFolder && (
                <div className="workspace-rename-backdrop">
                    <section className="workspace-rename-dialog" role="alertdialog" aria-modal="true"
                        aria-labelledby="folder-delete-title" aria-describedby="folder-delete-description">
                        <h2 id="folder-delete-title">Delete folder?</h2>
                        <p id="folder-delete-description">
                            Deleting “{selectedFolder.name}” will also permanently delete its subfolders and files.
                        </p>
                        <div className="workspace-rename-actions">
                            <button type="button" onClick={() => setDeleteOpen(false)} disabled={busy}>Cancel</button>
                            <button type="button" className="folder-delete-confirm" onClick={deleteSelectedFolder} disabled={busy}>
                                Delete folder
                            </button>
                        </div>
                    </section>
                </div>
            )}
            <div className="files-list">
                {materials.length === 0 && <p>No uploads in this folder yet.</p>}
                {materials.map(material => (
                    <article key={material.id}>
                        <div className="material-heading">
                            <h3>{material.name}</h3>
                            <div className="material-actions">
                                <button
                                    type="button"
                                    className="search-btn importance-toggle"
                                    disabled={busy}
                                    onClick={() => onToggleImportance(material)}
                                    aria-label={material.is_important ? "Remove importance" : "Mark important"}
                                    title={material.is_important ? "Remove importance" : "Mark important"}
                                    aria-pressed={material.is_important}
                                >
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path
                                            d="m12 2.5 2.95 6 6.62.96-4.79 4.67 1.13 6.59L12 17.61l-5.91 3.11 1.13-6.59L2.43 9.46l6.62-.96L12 2.5Z"
                                            fill={material.is_important ? "currentColor" : "none"}
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.8"
                                        />
                                    </svg>
                                </button>
                                <MaterialViewer material={material} />
                            </div>
                        </div>
                        {material.status !== "ready" && (
                            <p role="status">
                                {material.status === "processing" && "Uploaded; waiting for processing"}
                                {material.status === "uploading" && "Upload incomplete"}
                                {material.status === "failed" && (material.processing_error || "Upload failed")}
                            </p>
                        )}
                        {isMediaKind(material.kind) &&
                            <MaterialTranscription material={material} />}
                    </article>
                ))}
            </div>
        </section>
    );
}
