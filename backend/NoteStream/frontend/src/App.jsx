import {Routes, Route, useLocation} from "react-router-dom";
import TopNavBar from "./components/TopNavBar";
import SideBar from "./components/SideBar";
import Search from "./pages/Search";
import Home from "./pages/Home";
import Login from "./pages/Login";
import "./App.css";

export default function App() {
    {/* Reroutes so sidebar and topnavbar dont appear on the login page */}
    const {pathname } = useLocation();
    if (pathname === "/") return <Login />;

    return (
        <div className="app-layout">
            <TopNavBar />
            <div className="app-body">
                <SideBar />
                <main className="app-main">
                    <Routes>
                        <Route path="/home" element={<Home />} />
                        <Route path="/search" element={<Search />} />
                    </Routes>
                </main>
            </div>
        </div>
    );
}