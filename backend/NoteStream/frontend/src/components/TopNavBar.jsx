import { Link } from "react-router-dom";
import "./TopNavBar.css";

export default function TopNavBar() {
    return (
        <header className="topnav">
            <Link to="/" className="title-link">
                <h1>Note Stream</h1>
            </Link>
            <Link to="/search" className="search-btn">Search</Link>
        </header>
    );
}