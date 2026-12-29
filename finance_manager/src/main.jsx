import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./i18n";
import "./index.css";
import App from "./App";
import { PreferencesProvider } from "./context/PreferencesContext";
import { SessionProvider } from "./context/SessionContext";
import AuthGate from "./components/AuthGate";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <PreferencesProvider>
        <SessionProvider>
          {/* Admin session of the suite: login screen until /api/auth/me answers */}
          <AuthGate app="finance">
            <App />
          </AuthGate>
        </SessionProvider>
      </PreferencesProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
