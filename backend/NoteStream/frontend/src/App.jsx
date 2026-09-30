import './App.css'

import SideBar from "./SideBar.jsx"
import TopNavBar from "./TopNavBar.jsx";

function App() {
  return (
      <div className="App">

          <TopNavBar />

          <div className="appLayout">
              <SideBar />

            <main>
              <h1>Note Stream</h1>


            </main>
          </div>

      </div>
  )
}

export default App
