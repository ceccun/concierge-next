"use client";

import QRCode from "qrcode";
import { useMemo } from "react";

/** A QR code with joined, rounded dots and rounded corner marks. */
export function Qr({ value, label }: { value: string | null; label: string }) {
  const drawing = useMemo(() => {
    if (!value) return null;
    const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
    const n = modules.size;
    const corner = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
    const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && !corner(x, y) && Boolean(modules.get(y, x));
    let d = "";
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!dark(x, y)) continue;
        d += `M${x + 0.5} ${y + 0.5}h0`;
        if (dark(x + 1, y)) d += "h1";
        if (dark(x, y + 1)) d += `M${x + 0.5} ${y + 0.5}v1`;
      }
    }
    return { n, d };
  }, [value]);

  return (
    <div className="qr" role="img" aria-label={label}>
      {drawing && (
        <svg viewBox={`0 0 ${drawing.n} ${drawing.n}`}>
          <path d={drawing.d} stroke="#000" strokeWidth="0.9" strokeLinecap="round" fill="none" />
          {[
            [0, 0],
            [drawing.n - 7, 0],
            [0, drawing.n - 7],
          ].map(([x, y]) => (
            <g key={`${x},${y}`} transform={`translate(${x} ${y})`}>
              <rect x="0.5" y="0.5" width="6" height="6" rx="1.7" fill="none" stroke="#000" />
              <rect x="2" y="2" width="3" height="3" rx="0.7" />
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}
