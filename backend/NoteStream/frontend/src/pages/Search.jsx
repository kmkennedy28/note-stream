import "./Search.css";

export default function Search({ onSearch, search, onClear, disabled }) {
    return (
        <div className="search-page">
            <form className="search-bar" role="search" onSubmit={onSearch}>
                <input
                    className="search-input"
                    type="search"
                    name="query"
                    placeholder="Search notes"
                    aria-label="Search notes"
                />
                <button className="search-submit" type="submit" disabled={disabled}>Search</button>
            </form>
            {search && <section>
                <h2>Results for “{search.query}”</h2>
                <button type="button" onClick={onClear} disabled={disabled}>Clear results</button>
                {search.matches.length === 0 && <p>No matching materials.</p>}
                {search.matches.map(match => (
                    <article key={match.chunk_id}>
                        <h3>{match.material_name}</h3>
                        <p>{match.excerpt}</p>
                    </article>
                ))}
            </section>}
        </div>
    );
}
