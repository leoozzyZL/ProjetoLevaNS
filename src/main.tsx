import React from "react";
import ReactDOM from "react-dom/client";
import Launch from "./Launch";
const App = import.meta.env.MODE === "demo" ? React.lazy(() => import("./App")) : Launch;
import "./index.css";
import "./accessibility.css";
import "./components/DemoWorkspace.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <React.Suspense fallback={<p role="status">Abrindo Leva Nós…</p>}>
      <App />
    </React.Suspense>
  </React.StrictMode>,
);
