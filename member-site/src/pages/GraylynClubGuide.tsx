import { m, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ArrowRight, ArrowUpRight, MapPin, Star, Ticket, Waves } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Link, type To } from "react-router-dom";
import "./graylynClubGuide.css";

const place = "ChIJZdZcg5nkxokRQXAYnbU0P1E";
const address = "Graylyn Crest Swim Club, 2002 Marsh Rd, Wilmington, DE 19810";
const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}&query_place_id=${place}`;
const directions = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&destination_place_id=${place}`;

export function GraylynClubGuide({ guestPasses, clubRules, children }: { guestPasses?: To; clubRules: To; children: ReactNode }) {
  const gallery = useRef<HTMLElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: gallery, offset: ["start end", "end start"] });
  const shift = useTransform(scrollYProgress, [0, 1], ["-6%", "6%"]);
  return <>
    <section id="graylyn-reviews" className="graylyn-review-scene" tabIndex={-1} aria-labelledby="graylyn-club-reviews-title">
      <header className="graylyn-review-heading">
        <p className="my-graylyn-meta"><Star size={15} aria-hidden="true" /> Google Maps</p>
        <h2 id="graylyn-club-reviews-title">What visitors say</h2>
      </header>
      <a className="graylyn-club-review-link" href={maps}>Read Google reviews <ArrowUpRight size={17} aria-hidden="true" /></a>
    </section>
    {children}
    <section className="graylyn-club-guide" aria-labelledby="graylyn-club-guide-heading">
      <figure className="graylyn-club-photo" ref={gallery}>
        <m.div aria-hidden="true" style={reduceMotion ? undefined : { y: shift }} />
        <figcaption><Waves size={18} aria-hidden="true" /> Graylyn Crest Swim Club</figcaption>
      </figure>
      <div className="graylyn-club-main">
        <header>
          <p className="my-graylyn-meta">At the club</p>
          <h2 id="graylyn-club-guide-heading">Meet you on<br />Marsh Road.</h2>
          <p>2002 Marsh Road<br />Wilmington, DE 19810</p>
          <a className="graylyn-club-directions" href={directions}><MapPin size={17} aria-hidden="true" /> Get directions <ArrowUpRight size={17} aria-hidden="true" /></a>
        </header>

        <nav className="graylyn-club-actions" aria-label="Club information">
          {guestPasses && <Link to={guestPasses}><Ticket aria-hidden="true" size={22} /><span><strong>Bring a guest</strong>Buy or share a guest pass</span><ArrowUpRight size={20} aria-hidden="true" /></Link>}
          <Link to={clubRules}><Waves aria-hidden="true" size={22} /><span><strong>Club information &amp; pool rules</strong>Check the rules before your visit</span><ArrowRight size={20} aria-hidden="true" /></Link>
        </nav>
      </div>
    </section>
  </>;
}
