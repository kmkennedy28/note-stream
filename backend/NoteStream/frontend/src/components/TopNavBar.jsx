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
                        {isSidebarOpen ? (
                            <path d="M19 12H5m0 0 7-7m-7 7 7 7" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                        ) : (
                            <path d="M5 12h14m0 0-7-7m7 7-7 7" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                        )}
                    </svg>
                </button>
                <Link to="/home" className="search-btn" aria-label="Home">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10Z" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                    </svg>
                </Link>
                <h1>Note Stream</h1>
            </div>

            {pageTitle1 && (<h2 className="class-title">{pageTitle1}</h2>)}{pageTitle && (<h2 className="class-title">{pageTitle}</h2>)}

            <nav className="topnav-actions" aria-label="Main actions">
                <Link to="/search" className="search-btn" aria-label="Search">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
                        <path d="m16 16 4 4" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
                    </svg>
                </Link>
                <Link to="/upload-materials" className="search-btn" aria-label="Upload">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
                    </svg>
                </Link>
            </nav>
        </header>
    );
}