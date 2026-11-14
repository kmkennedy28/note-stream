import {Link, useMatch} from "react-router-dom";
import {classes} from '../classes';
import "./TopNavBar.css";

export default function TopNavBar() {
    const match = useMatch("/class/:id");
    const current = match ? classes.find((c) => c.id === Number(match.params.id)) : null;
    const classTitle = current?.name;
    return (
        <header className="topnav">
            <Link to="/" className="title-link">
                <h1>Note Stream</h1>
            </Link>

            {classTitle && (<h2 className="class-title">{classTitle}</h2>)}

            <Link to="/search" className="search-btn">Search</Link>
        </header>
    );
}