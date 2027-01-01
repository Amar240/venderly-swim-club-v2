import { m, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { useRef, type Ref } from "react";
import { Link, type To } from "react-router-dom";
import { GraylynForecast } from "./GraylynForecast";

export function GraylynArrival({ heading, passes }: { heading: Ref<HTMLHeadingElement>; passes?: To }) {
  const scene = useRef<HTMLElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress: approach } = useScroll({ target: scene, offset: ["start start", "end end"] });
  const { scrollYProgress: reveal } = useScroll({ target: deck, offset: ["start end", "start 0.45"] });

  const cameraScale = useTransform(approach, [0, 0.25, 1], [1, 1.17, 2.28]);
  const cameraX = useTransform(approach, [0, 1], ["0%", "-6%"]);
  const cameraY = useTransform(approach, [0, 1], ["0%", "-12%"]);
  const waterOpacity = useTransform(approach, [0.3, 0.85, 1], [0, 0.38, 0.62]);
  const shimmerSize = useTransform(approach, [0.25, 1], [0.82, 1.36]);
  const titleOpacity = useTransform(approach, [0.08, 0.58], [1, 0]);
  const titleY = useTransform(approach, [0, 0.65], [0, -85]);
  const deckY = useTransform(reveal, [0, 1], [34, 0]);

  const openForecast = () => {
    const forecast = document.getElementById("graylyn-forecast");
    forecast?.focus({ preventScroll: true });
    forecast?.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth" });
  };

  return <>
    <section className="my-graylyn-arrival" ref={scene} aria-labelledby="graylyn-home-title">
      <div className="my-graylyn-hero">
        <m.div className="my-graylyn-camera" aria-hidden="true"
          style={reduceMotion ? undefined : { scale: cameraScale, x: cameraX, y: cameraY }} />
        <div className="my-graylyn-hero-shade" aria-hidden="true" />
        <m.div className="my-graylyn-water-light" aria-hidden="true"
          style={reduceMotion ? undefined : { opacity: waterOpacity, scale: shimmerSize }} />

        <m.div className="my-graylyn-hero-copy" style={reduceMotion ? undefined : { opacity: titleOpacity, y: titleY }}>
          <p className="my-graylyn-meta">{passes ? "Member home" : "Graylyn Crest"} · Wilmington, Delaware</p>
          <h1 id="graylyn-home-title" ref={heading} tabIndex={-1}>See you<br /><em>poolside.</em></h1>
          <p>{passes ? "Gate passes and the local forecast for your next visit to Graylyn Crest." : "Check the local forecast and plan your next visit to Graylyn Crest."}</p>
          {passes && <Link className="my-graylyn-hero-link" to={passes}>
            Open membership passes <ArrowUpRight size={19} aria-hidden="true" />
          </Link>}
        </m.div>
        <button type="button" className="my-graylyn-scroll" onClick={openForecast}>
          <span><ArrowDown size={19} aria-hidden="true" /></span> Plan your visit
        </button>
      </div>
    </section>

    <div className="my-graylyn-deck-reveal" ref={deck}>
      <m.div style={reduceMotion ? undefined : { y: deckY }}>
        <GraylynForecast />
      </m.div>
    </div>
  </>;
}
