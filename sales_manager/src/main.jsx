import "same-runtime";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App.jsx";
import AuthGate from "./components/AuthGate.jsx";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Failed to find root element");
}

createRoot(rootElement).render(
  <BrowserRouter>
    {/* Admin session of the suite: login screen until /api/auth/me answers */}
    <AuthGate app="sales">
      <App />
    </AuthGate>
  </BrowserRouter>,
);
