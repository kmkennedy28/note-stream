import { useEffect, useRef, useState } from "react";
import {Link, useLocation} from "react-router-dom";
import "./TopNavBar.css";

export default function TopNavBar({
    isSidebarOpen, onSidebarToggle, onSignOut, onRename, workspaceName, title, email, busy,
    notification, onNotificationDismiss,
}) {
    const { pathname } = useLocation();
    const pageTitles = { "/upload-materials": "New Note", "/search": "Search" };
    const pageTitle = title ?? pageTitles[pathname];
    const [menuOpen, setMenuOpen] = useState(false);
    const [renameOpen, setRenameOpen] = useState(false);
    const [fadingNotificationId, setFadingNotificationId] = useState(null);
    const menuRef = useRef(null);
    const notificationId = notification?.id;

    useEffect(() => {
        if (!notificationId) return undefined;
        const fadeTimer = window.setTimeout(() => setFadingNotificationId(notificationId), 9700);
        const dismissTimer = window.setTimeout(onNotificationDismiss, 10000);
        return () => {
            window.clearTimeout(fadeTimer);
            window.clearTimeout(dismissTimer);
        };
    }, [notificationId, onNotificationDismiss]);

    useEffect(() => {
        if (!menuOpen && !renameOpen) return undefined;
        function handlePointerDown(event) {
            if (menuOpen && !menuRef.current?.contains(event.target)) setMenuOpen(false);
        }
        function handleKeyDown(event) {
            if (event.key === "Escape") {
                setMenuOpen(false);
                setRenameOpen(false);
            }
        }
        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [menuOpen, renameOpen]);

    async function submitRename(event) {
        const saved = await onRename(event);
        if (saved) setRenameOpen(false);
    }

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

            {pageTitle && <h2 className="class-title">{pageTitle}</h2>}

            {notification && (
                <p className={`topnav-notification topnav-notification-${notification.type}${fadingNotificationId === notification.id ? " is-fading" : ""}`}
                    role={notification.type === "error" ? "alert" : "status"}>
                    {notification.text}
                </p>
            )}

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
        <div className="account-menu" ref={menuRef}>
          <button
            type="button"
            className="search-btn account-menu-toggle"
            onClick={() => setMenuOpen(open => !open)}
            aria-label={`Account${email ? ` for ${email}` : ""}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls="account-menu-options"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-4.42 0-8 2.24-8 5v3h16v-3c0-2.76-3.58-5-8-5Z" fill="currentColor" />
            </svg>
          </button>
          {menuOpen && (
            <div className="account-menu-options" id="account-menu-options" role="menu">
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setRenameOpen(true); }}
                disabled={busy || !workspaceName}>
                Rename workspace
              </button>
              <button type="button" role="menuitem" onClick={onSignOut} disabled={busy}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </nav>
      {renameOpen && (
        <div className="workspace-rename-backdrop">
          <section className="workspace-rename-dialog" role="dialog" aria-modal="true"
            aria-labelledby="workspace-rename-title">
            <h2 id="workspace-rename-title">Rename workspace</h2>
            <form onSubmit={submitRename}>
              <label htmlFor="workspace-name">Workspace name</label>
              <input key={workspaceName} id="workspace-name" name="name"
                defaultValue={workspaceName} required maxLength={200} autoFocus />
              <div className="workspace-rename-actions">
                <button type="button" onClick={() => setRenameOpen(false)} disabled={busy}>Cancel</button>
                <button type="submit" disabled={busy}>Save name</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </header>
  );
}
