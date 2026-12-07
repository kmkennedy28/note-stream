import {Link, useLocation} from "react-router-dom";
import "./TopNavBar.css";

export default function TopNavBar({ isSidebarOpen, onSidebarToggle, onSignOut, email, busy }) {
    const { pathname } = useLocation();
    const pageTitles = { "/upload-materials": "New Note", "/search": "Search" };
    const pageTitle = pageTitles[pathname];
    return (
        <header className="topnav">
            <div className="topnav-brand">
                <button
                    className="sidebar-toggle"
                    type="button"
                    onClick={onSidebarToggle}
                    aria-expanded={isSidebarOpen}
                    aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
                    aria-controls="sidebar-links"
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="12" cy="5" r="2" />
                        <circle cx="12" cy="12" r="2" />
                        <circle cx="12" cy="19" r="2" />
                    </svg>
                </button>
                <Link to="/home" className="title-link">
                    <h1>Note Stream</h1>
                </Link>
            </div>

            {pageTitle && <h2 className="class-title">{pageTitle}</h2>}

            <nav className="topnav-actions" aria-label="Main actions">
                <Link to="/search" className="search-btn">Search</Link>
                <Link to="/upload-materials" className="search-btn">Upload</Link>
                <button type="button" className="search-btn" onClick={onSignOut} disabled={busy}
                    aria-label={`Sign out of ${email}`}>Sign out</button>
            </nav>
        </header>
    );
}
