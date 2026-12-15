import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./style.css";
const root = createRoot(document.getElementById("root")!);
// Resolve local type metrics before laying out the canvas and the ledger.
await Promise.allSettled([
  document.fonts.load('400 64px "Instrument Serif"'),
  document.fonts.load('italic 64px "Instrument Serif"'),
  document.fonts.load("500 14px Inter"),
  document.fonts.load('12px "IBM Plex Mono"'),
]);
if (new URLSearchParams(location.search).has("devnet")) {
  const { Devnet } = await import("./Devnet");
  root.render(<Devnet />);
} else root.render(<App />);
