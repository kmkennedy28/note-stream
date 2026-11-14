import "./Home.css";
import ClassCard from "../components/ClassCard";
import { classes } from "../classes";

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