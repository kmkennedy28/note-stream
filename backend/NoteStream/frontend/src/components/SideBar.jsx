import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./SideBar.css";

export default function SideBar({ isOpen, workspace, folders = [], selectedFolder, onSelect, onCreate, busy }) {
    const [isHovered, setIsHovered] = useState(false);
    const [createOpen, setCreateOpen] = useState(false);
    const createRef = useRef(null);
    const expanded = isOpen || isHovered;
    const childFolders = new Map();
    folders.forEach(folder => {
        const siblings = childFolders.get(folder.parent_id) ?? [];
        siblings.push(folder);
        childFolders.set(folder.parent_id, siblings);
    });

    function renderFolders(parentId = null, depth = 0) {
        return (childFolders.get(parentId) ?? []).map(folder => (
            <Fragment key={folder.id}>
                <Link to="/home" className="pill sidebar-folder" aria-current={selectedFolder === folder.id || undefined}
                    style={{
                        marginLeft: `${depth * 12}px`,
                        width: `calc(100% - ${depth * 12}px)`,
                        boxSizing: "border-box",
                    }}
                    onClick={() => onSelect(folder.id)}>
                    {folder.name}
                </Link>
                {renderFolders(folder.id, depth + 1)}
            </Fragment>
        ));
    }

    useEffect(() => {
        if (!createOpen) return undefined;
        function handlePointerDown(event) {
            if (!createRef.current?.contains(event.target)) setCreateOpen(false);
        }
        function handleKeyDown(event) {
            if (event.key === "Escape") setCreateOpen(false);
        }
        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [createOpen]);

    async function submitCreate(event) {
        const created = await onCreate(event);
        if (created) setCreateOpen(false);
    }

    return (
        <nav
            className={`sidebar${expanded ? "" : " sidebar-closed"}`}
            aria-label="Workspace folders"
            id="sidebar-links"
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
        >
            {expanded && workspace && (
                <div className="sidebar-links">
                    <Link to="/home" className="pill" aria-current={selectedFolder === null || undefined}
                        onClick={() => onSelect(null)}>{workspace.name}</Link>
                    <div className="folder-create" ref={createRef}>
                        <button type="button" className="pill add" disabled={busy}
                            aria-expanded={createOpen} aria-controls="folder-create-options"
                            onClick={() => setCreateOpen(open => !open)}>
                            Add folder
                        </button>
                        {createOpen && (
                            <form className="folder-create-options" id="folder-create-options" onSubmit={submitCreate}>
                                <label htmlFor="folder-name">New folder</label>
                                <input id="folder-name" name="name" required maxLength={200} autoFocus />
                                <label htmlFor="folder-parent">Place inside</label>
                                <select id="folder-parent" name="parent_id" defaultValue="">
                                    <option value="">Workspace root</option>
                                    {folders.map(folder => (
                                        <option key={folder.id} value={folder.id}>
                                            {folder.parent_id ? "> " : ""}{folder.name}
                                        </option>
                                    ))}
                                </select>
                                <div className="folder-create-actions">
                                    <button type="button" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</button>
                                    <button type="submit" disabled={busy}>Create</button>
                                </div>
                            </form>
                        )}
                    </div>
                    {renderFolders()}
                </div>
            )}
        </nav>
    );
}
