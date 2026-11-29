// Wardy, the shield who lives on the owner's phone. Copied from Aleksandr's earlier Solana app, seeker-shield (Oct 2026),
// trimmed to the moods this app uses. His mood is the vault's state at a glance, never decoration.
import { useId } from "react";

export type WardyMood = "happy" | "calm" | "worried" | "alarmed" | "sleepy" | "eating";

const SHIELD_PATH = "M60 0C44 10 26 16 0 16V64C0 104 28 126 60 140C92 126 120 104 120 64V16C94 16 76 10 60 0Z";
const INK = "#050809";

const TONE: Record<WardyMood, string> = {
  happy: "var(--allow-fg)",
  calm: "var(--allow-fg)",
  eating: "var(--allow-fg)",
  worried: "var(--hold-fg)",
  alarmed: "var(--danger-text)",
  sleepy: "var(--muted)",
};

const LABEL: Record<WardyMood, string> = {
  happy: "Wardy looks happy",
  calm: "Wardy looks calm",
  eating: "Wardy is busy",
  worried: "Wardy looks worried",
  alarmed: "Wardy looks alarmed",
  sleepy: "Wardy is asleep",
};

export function WardyMascot({ mood = "calm", size = 120 }: { mood?: WardyMood; size?: number }) {
  const base = TONE[mood];
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="-10 -14 140 164" width={size} height={(size * 164) / 140} className={`wardy wardy-${mood}`} role="img" aria-label={LABEL[mood]}>
      <defs>
        <radialGradient id={`${id}-body`} cx="32%" cy="22%" r="85%">
          <stop offset="0%" style={{ stopColor: `color-mix(in srgb, ${base} 70%, white)` }} />
          <stop offset="55%" style={{ stopColor: base }} />
          <stop offset="100%" style={{ stopColor: `color-mix(in srgb, ${base} 72%, black)` }} />
        </radialGradient>
        <linearGradient id={`${id}-side`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: `color-mix(in srgb, ${base} 55%, black)` }} />
          <stop offset="100%" style={{ stopColor: `color-mix(in srgb, ${base} 35%, black)` }} />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="white" stopOpacity="0.55" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="wardy-body">
        <path d={SHIELD_PATH} fill={`url(#${id}-side)`} transform="translate(0 9)" />
        <path d={SHIELD_PATH} fill={`url(#${id}-body)`} />
        <path d="M60 3C45 12 27 18 4 18" fill="none" stroke="white" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
        <path d="M14 26C14 22 28 20 42 17C34 30 24 44 16 58C14 48 14 36 14 26Z" fill={`url(#${id}-shine)`} />

        {mood === "happy" && (
          <g stroke={INK} fill="none" strokeWidth="7" strokeLinecap="round">
            <path d="M31 70 Q41 56 51 70" />
            <path d="M69 70 Q79 56 89 70" />
          </g>
        )}
        {mood === "calm" && (
          <g className="wardy-eyes">
            <ellipse cx="41" cy="66" rx="11" ry="15" fill={INK} />
            <ellipse cx="79" cy="66" rx="11" ry="15" fill={INK} />
            <circle cx="45" cy="59" r="3.2" fill="white" opacity="0.9" />
            <circle cx="83" cy="59" r="3.2" fill="white" opacity="0.9" />
          </g>
        )}
        {mood === "worried" && (
          <g>
            <g className="wardy-eyes">
              <ellipse cx="41" cy="70" rx="10" ry="13" fill={INK} />
              <ellipse cx="79" cy="70" rx="10" ry="13" fill={INK} />
              <circle cx="44.5" cy="64" r="2.8" fill="white" opacity="0.9" />
              <circle cx="82.5" cy="64" r="2.8" fill="white" opacity="0.9" />
            </g>
            <path d="M28 50 L50 44" stroke={INK} strokeWidth="6" strokeLinecap="round" fill="none" />
            <path d="M92 50 L70 44" stroke={INK} strokeWidth="6" strokeLinecap="round" fill="none" />
          </g>
        )}
        {mood === "alarmed" && (
          <g fill={INK}>
            <circle cx="41" cy="64" r="14" />
            <circle cx="79" cy="64" r="14" />
            <circle cx="41" cy="64" r="5" fill={base} />
            <circle cx="79" cy="64" r="5" fill={base} />
            <ellipse cx="60" cy="100" rx="7" ry="9" />
          </g>
        )}
        {mood === "sleepy" && (
          <g stroke={INK} fill="none" strokeWidth="6" strokeLinecap="round">
            <path d="M31 68 Q41 76 51 68" />
            <path d="M69 68 Q79 76 89 68" />
          </g>
        )}
        {mood === "eating" && (
          <g>
            <path d="M31 62 Q41 50 51 62" stroke={INK} fill="none" strokeWidth="7" strokeLinecap="round" />
            <path d="M69 62 Q79 50 89 62" stroke={INK} fill="none" strokeWidth="7" strokeLinecap="round" />
            <ellipse cx="60" cy="98" rx="16" ry="12" fill={INK} className="wardy-mouth" />
          </g>
        )}
      </g>
      {mood === "sleepy" ? (
        <text x="104" y="6" className="wardy-z" fill="var(--muted)" fontSize="22" fontWeight="600">
          z
        </text>
      ) : null}
    </svg>
  );
}
