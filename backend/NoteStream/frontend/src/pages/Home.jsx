import "./Home.css";
import ClassCard from "../components/ClassCard";

const classes = [
    { id: 1, name: "Python", notes: ["notes 1", "notes 2", "notes 3"], keywords: ["loop", "string"] },
    { id: 2, name: "Python", notes: ["notes 1", "notes 2", "notes 3"], keywords: ["loop", "string"] },
    { id: 3, name: "Sweng", notes: ["notes 1", "notes 2", "notes 3"], keywords: ["agile"] },
];

export default function Home() {
    return (
        <>
            <main className="grid">
                {classes.map((c) => (
                    <ClassCard key={c.id} {...c} />
                ))}
            </main>
        </>
    );
}