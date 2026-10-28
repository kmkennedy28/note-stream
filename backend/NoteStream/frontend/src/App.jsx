import { Routes, Route } from "react-router-dom";
import TopNavBar from "./components/TopNavBar";
import SideBar from "./components/SideBar";
import Search from "./pages/Search";
import Home from "./pages/Home";
import "./App.css";

export default function App() {
    return (
        <div className="app-layout">
            <TopNavBar />
            <div className="app-body">
                <SideBar />
                <main className="app-main">
                    <Routes>
                        <Route path="/" element={<Home />} />
                        <Route path="/search" element={<Search />} />
                    </Routes>
                </main>
            </div>
        </div>
    );
}