import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { domAnimation, LazyMotion } from "framer-motion";
import { MyGraylyn } from "./pages/MyGraylyn";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <LazyMotion features={domAnimation} strict>
    <BrowserRouter>
      <Routes><Route path="/my-graylyn/*" element={<MyGraylyn />} /></Routes>
    </BrowserRouter>
  </LazyMotion>
);
