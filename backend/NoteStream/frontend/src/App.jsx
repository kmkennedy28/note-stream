import { useState } from 'react'
import heroImg from './assets/hero.png'
import reactLogo from './assets/react.svg'
import viteLogo from './assets/vite.svg'
import './App.css'
import sidebar from "./sidebar"

function App() {
  return (
      <div>

        <sidebar />

        <main>
          <h1>Note Stream</h1>
          <p>Welcome to Note Stream!</p>

        </main>

      </div>
  )
}

export default App
