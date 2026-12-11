import MaterialViewer from "../components/MaterialViewer";
import "./Search.css";

function locationLabel(match) {
    if (match.page_number) return `Page ${match.page_number}`;
    if (match.slide_number) return `Slide ${match.slide_number}`;
    if (match.start_seconds != null) {
        const seconds = Math.floor(match.start_seconds);
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    }
    return null;
}

export default function Search({ onSearch, search, onClear, disabled, loading, materials }) {
    return (
        <div className="search-page">
            <form className="search-bar" role="search" onSubmit={onSearch}>
                <input
                    className="search-input"
                    type="search"
                    name="query"
                    maxLength={512}
                    placeholder="Search notes"
                    aria-label="Search notes"
                />
                <button className="search-submit" type="submit" disabled={disabled}>Search</button>
            </form>
            {loading && <p role="status">Searching materials…</p>}
            {search && <section>
                {search.mode === "keyword" && <p role="status">Showing keyword results. Semantic search is unavailable for this request.</p>}
                <h2>Results for “{search.query}”</h2>
                <button type="button" onClick={onClear} disabled={disabled}>Clear results</button>
                {search.matches.length === 0 && <p>No matching materials.</p>}
                {search.matches.map(match => {
                    const material = materials.find(item => item.id === match.material_id);
                    const location = locationLabel(match);
                    return (
                    <article key={match.chunk_id}>
                        <h3>{match.material_name}</h3>
                        <p>{[match.kind ?? material?.kind, location,
                            (match.is_important ?? material?.is_important) ? "Important" : null]
                            .filter(Boolean).join(" · ")}</p>
                        <p>{match.excerpt}</p>
                        {material && <MaterialViewer material={material} match={match} label="Open source" />}
                    </article>
                ); })}
            </section>}
        </div>
    );
}
