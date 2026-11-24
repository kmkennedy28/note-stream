import {Link, useLocation, useMatch} from "react-router-dom";
import {classes} from '../classes';
import "./TopNavBar.css";

export default function TopNavBar({ isSidebarOpen, onSidebarToggle }) {
    const match = useMatch("/class/:id");
    const { pathname } = useLocation();
    const current = match ? classes.find((c) => c.id === Number(match.params.id)) : null;
    const pageTitle = pathname === "/upload-materials" ? "New Note" : current?.name;
    const pageTitle1 = pathname === "/search" ? "Search" : current?.name;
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

            {pageTitle && (<h2 className="class-title">{pageTitle}</h2>)}{pageTitle1 && (<h2 className="class-title">{pageTitle1}</h2>)}

            <nav className="topnav-actions" aria-label="Main actions">
                <Link to="/search" className="search-btn">Search</Link>
                <Link to="/upload-materials" className="search-btn">Upload</Link>
            </nav>
        </header>
    );
}