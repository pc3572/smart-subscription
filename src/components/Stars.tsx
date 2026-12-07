import { useState } from "react";

/** 1~5 별점. onChange 가 있으면 클릭으로 바로 바꾼다. */
export function Stars({ value, onChange, size = 18 }: { value: number; onChange?: (n: number) => void; size?: number }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <span role={onChange ? "radiogroup" : undefined} aria-label={`별점 ${value}점`} className="inline-flex items-center gap-0.5" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map(n => {
        const on = n <= shown;
        const cls = `leading-none transition-transform ${on ? "text-[#d28b12]" : "text-line-strong"} ${onChange ? "cursor-pointer hover:scale-110" : ""}`;
        return onChange ? (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`${n}점`}
            className={`${cls} rounded-sm focus-visible:ring-2 focus-visible:ring-ring/40`} style={{ fontSize: size }}
            onMouseEnter={() => setHover(n)} onClick={() => onChange(n)}>★</button>
        ) : (
          <span key={n} className={cls} style={{ fontSize: size }} aria-hidden>★</span>
        );
      })}
    </span>
  );
}
