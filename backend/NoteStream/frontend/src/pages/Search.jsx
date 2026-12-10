import "./Search.css";

export default function Search() {
    return (
        <div className="search-page">
            <div className="search-bar" role="search">
                <input
                    className="search-input"
                    type="search"
                    placeholder="Search notes"
                    aria-label="Search notes"
                />
                <button className="search-submit" type="button">Search</button>
            </div>
        </div>
    );
}