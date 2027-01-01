import { useInView } from "framer-motion";
import { useRef, type CSSProperties } from "react";
import "./graylynWeatherScene.css";

export type SkyPhase = "dawn" | "day" | "dusk" | "night";
type Atmosphere = "clear" | "cloud" | "rain" | "snow" | "storm";

const phases: SkyPhase[] = ["dawn", "day", "dusk", "night"];
function scatter(index: number, salt: number) {
  const value = Math.sin((index + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function particles(count: number, kind: "rain" | "snow" | "wind" | "stars") {
  return Array.from({ length: count }, (_, i) => {
    const tempo = scatter(i, 47);
    const duration = kind === "rain" ? 0.7 + tempo * 0.65 : 4 + tempo * 7;
    return <i key={i} style={{
      "--x": `${scatter(i, 73) * 104 - 2}%`,
      "--y": `${scatter(i, 31) * 96}%`,
      "--size": `${(kind === "snow" ? 5 : 2) + scatter(i, 29) * (kind === "snow" ? 9 : 4)}px`,
      "--duration": `${duration}s`,
      "--delay": `-${scatter(i, 59) * duration}s`,
    } as CSSProperties} />;
  });
}

const stars = particles(34, "stars");
const rain = particles(56, "rain");
const snow = particles(72, "snow");
const wind = particles(20, "wind");

export function GraylynWeatherScene({ phase, daytime, atmosphere, windy, hot, position }: {
  phase: SkyPhase;
  daytime: boolean;
  atmosphere: Atmosphere;
  windy: boolean;
  hot: boolean;
  position: number;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const visible = useInView(scene);
  const cloudCover = atmosphere !== "clear";

  return (
    <div ref={scene} className="graylyn-sky" data-phase={phase} data-daytime={daytime} data-atmosphere={atmosphere}
      data-windy={windy} data-active={visible ? "true" : "false"} aria-hidden="true"
      style={{ "--orb-x": `${60 + position * 28}%`, "--orb-y": `${14 - 6 * Math.sin(position * Math.PI)}%`,
        "--sky-tint": `${Math.round(12 + 28 * position)}%` } as CSSProperties}>
      {phases.map((layer) => <div key={layer} className="graylyn-sky-gradient" data-layer={layer} />)}
      <div className="graylyn-sky-stars">{stars}</div>
      <div className="graylyn-sky-orbit"><span className="graylyn-sky-sun" /><span className="graylyn-sky-moon" /></div>
      {cloudCover && <div className="graylyn-sky-clouds"><i /><i /><i /><i /></div>}
      {atmosphere === "storm" && <div className="graylyn-sky-lightning"><i /><i /></div>}
      {(atmosphere === "rain" || atmosphere === "storm") && <div className="graylyn-sky-rain">{rain}</div>}
      {atmosphere === "snow" && <div className="graylyn-sky-snow">{snow}</div>}
      {windy && <div className="graylyn-sky-wind">{wind}</div>}
      {hot && <div className="graylyn-sky-heat" />}
      <div className="graylyn-sky-horizon" />
    </div>
  );
}
