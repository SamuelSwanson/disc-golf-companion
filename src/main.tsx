import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
// Inter, bundled with the app (no font download from the internet, so it works offline).
import "@fontsource-variable/inter";
import "./ui/tokens.css";
import { initTheme } from "./ui/theme";
import { router } from "./app/routes";

initTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
