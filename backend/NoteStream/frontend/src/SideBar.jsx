function SideBar() {
    return (
        <aside className="sidebar">
            <h2>Note Stream</h2>

            <nav>
                <p>My Workspaces</p>
                <button>Software Engineering</button>
                <button>Physics</button>
                <button>Personal</button>
            </nav>

            <button>+ New Workspace</button>
        </aside>
    )
}

export default SideBar