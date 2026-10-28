import { Link } from "react-router-dom";

export default function ClassCard({ id, name, notes, keywords }) {
    return (
        <Link to={`/class/${id}`} className="card">
            <div className="tab">{name}</div>
            <ul>
                {notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
            <h3>Keywords</h3>
            {keywords.map((k) => <p key={k}>{k}</p>)}
            <h3>Summaries</h3>
        </Link>
    );
}