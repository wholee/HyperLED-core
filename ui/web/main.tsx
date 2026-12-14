import { createRoot } from "react-dom/client";
import { WebApp } from "./WebApp";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<WebApp />);
}
