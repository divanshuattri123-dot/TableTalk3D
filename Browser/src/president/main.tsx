import { createRoot } from "react-dom/client";
import { StudioLayout } from "../studio/StudioLayout";
import PresidentApp from "./PresidentApp";
import "./president.css";

createRoot(document.getElementById("root")!).render(
  <StudioLayout><PresidentApp /></StudioLayout>
);
