import {useState} from "react";
import {Routes, Route, useLocation} from "react-router-dom";
import TopNavBar from "./components/TopNavBar";
import SideBar from "./components/SideBar";
import Search from "./pages/Search";
import UploadMaterials from "./pages/UploadMaterials";
import Home from "./pages/Home";
import Login from "./pages/Login";
import "./App.css";

export default function App() {
    {/* Reroutes so sidebar and topnavbar dont appear on the login page */}
    const {pathname } = useLocation();
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    if (pathname === "/") return <Login />;

    return (
        <div className="app-layout">
            <TopNavBar
                isSidebarOpen={isSidebarOpen}
                onSidebarToggle={() => setIsSidebarOpen((isOpen) => !isOpen)}
            />
            <div className="app-body">
                <SideBar isOpen={isSidebarOpen} />
                <main className="app-main">
                    <Routes>
                        <Route path="/home" element={<Home />} />
                        <Route path="/search" element={<Search />} />
                        <Route path="/upload-materials" element={<UploadMaterials />} />
                    </Routes>
                </main>
            </div>
        </div>
    );
}