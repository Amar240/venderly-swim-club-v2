import encodeQR from "qr";
import { useMemo } from "react";

/** The blank edge a QR code needs around it, in squares. */
const QUIET_EDGE = 4;

/** Drawn here in the browser. The text is never sent anywhere. */
export const QrCode = ({ text, label, className }: { text: string; label: string; className?: string }) => {
  const { size, path } = useMemo(() => {
    const rows = encodeQR(text, "raw", { ecc: "medium", border: QUIET_EDGE });
    const squares = rows.flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? [`M${x} ${y}h1v1h-1z`] : [])));
    return { size: rows.length, path: squares.join("") };
  }, [text]);

  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} className="fill-card" />
      <path d={path} className="fill-foreground" />
    </svg>
  );
};
