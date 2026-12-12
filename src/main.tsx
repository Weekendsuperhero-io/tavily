import "leaflet/dist/leaflet.css";
import "./index.css";
import { ThemeProvider } from "next-themes";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* next-themes' own pre-paint <script> never runs in a client-rendered app (index.html's does that job), and React 19
        warns about it; as a data block it stays inert and quiet. */}
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange scriptProps={{ type: "application/json" }}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
