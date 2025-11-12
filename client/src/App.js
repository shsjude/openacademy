import React, { useEffect, useState } from "react";
import "./App.css";

function App() {
  const [status, setStatus] = useState("Checking backend connection...");

  useEffect(() => {
    fetch("/health")
      .then((res) => res.json())
      .then((data) => setStatus(data.message))
      .catch(() =>
        setStatus("❌ Unable to connect to backend. Is the server running?")
      );
  }, []);

  return (
    <div className="App">
      <header className="App-header">
        <h1>OpenAcademy</h1>
        <p>Backend says: {status}</p>
        <p style={{ fontSize: "0.8rem", opacity: 0.7 }}>
          (Frontend running on port 3000, Backend on port 3001)
        </p>
      </header>
    </div>
  );
}

export default App;
