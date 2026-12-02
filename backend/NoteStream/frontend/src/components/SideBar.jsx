import { NavLink } from "react-router-dom";
import "./SideBar.css";

const classes = [
    { id: 1, name: "CMPEN" },
    { id: 2, name: "CMPSC" },
    { id: 3, name: "SWENG" },
];

export default function SideBar({ isOpen }) {
    return (
        <nav
            className={`sidebar${isOpen ? "" : " sidebar-closed"}`}
            aria-label="Class navigation"
            id="sidebar-links"
        >
            {isOpen && (
                <div className="sidebar-links">
                    {classes.map((c) => (
                        <NavLink key={c.id} to={`/class/${c.id}`} className="pill">
                            {c.name}
                        </NavLink>
                    ))}
                    <button className="pill add" type="button">+</button>
                </div>
            )}
        </nav>
    );
}