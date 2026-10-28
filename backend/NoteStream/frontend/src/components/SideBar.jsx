import { NavLink } from "react-router-dom";
import "./SideBar.css";

const classes = [
    { id: 1, name: "Python" },
    { id: 2, name: "Sweng" },
];

export default function SideBar() {
    return (
        <nav className="sidebar">
            {classes.map((c) => (
                <NavLink key={c.id} to={`/class/${c.id}`} className="pill">
                    {c.name}
                </NavLink>
            ))}
            <button className="pill add">+</button>
        </nav>
    );
}