import { Link } from "react-router-dom";
import "./SideBar.css";

export default function SideBar({ isOpen, workspace, folders = [], selectedFolder, onSelect, onCreate, busy }) {
    return (
        <nav
            className={`sidebar${isOpen ? "" : " sidebar-closed"}`}
            aria-label="Workspace folders"
            id="sidebar-links"
        >
            {isOpen && workspace && (
                <div className="sidebar-links">
                    <Link to="/home" className="pill" aria-current={selectedFolder === null || undefined}
                        onClick={() => onSelect(null)}>{workspace.name}</Link>
                    {folders.map(folder => (
                        <Link key={folder.id} to="/home" className="pill"
                            aria-current={selectedFolder === folder.id || undefined}
                            onClick={() => onSelect(folder.id)}>
                            {folder.parent_id ? "> " : ""}{folder.name}
                        </Link>
                    ))}
                    <form onSubmit={onCreate}>
                        <label htmlFor="folder-name">New folder</label>
                        <input id="folder-name" name="name" required maxLength={200} />
                        <button type="submit" className="pill add" disabled={busy}>Add folder</button>
                    </form>
                </div>
            )}
        </nav>
    );
}
