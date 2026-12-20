"use client";

import { useEffect, useState } from "react";
import styles from "./healing-loader.module.scss";

// HealingLoader: Hospital's own loading scene. A patient rests in bed, breathing gently, while
// the IV drips and the wall monitor traces a heartbeat. A doctor stands at the head of the bed
// with a clipboard. Pure CSS loops (healing-loader.module.scss), each 1.6 s or less.
// Colours come from the design tokens, so it follows the night-shift theme. With animations
// turned off (reduced motion) the scene stays still and only the words say it is loading.
//
//   <HealingLoader />                     medium, "Loading…"
//   <HealingLoader size="lg" />           large, with rotating messages (app start)
//   <HealingLoader size="sm" />           small, for a table or a card
//   <HealingLoader label="Saving bill" />  your own words
export type HealingLoaderSize = "sm" | "md" | "lg";

export const LOADER_MESSAGES = ["Checking vitals…", "Preparing the ward…", "Reading the chart…", "Almost there…"];
const MESSAGE_MS = 1800;

// Cycles through the friendly messages while the large loader is on screen.
function useRotatingMessage(enabled: boolean) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % LOADER_MESSAGES.length), MESSAGE_MS);
    return () => clearInterval(timer);
  }, [enabled]);
  return LOADER_MESSAGES[index]!;
}

export function HealingLoader({ size = "md", label }: { size?: HealingLoaderSize; label?: string }) {
  const rotates = size === "lg" && !label;
  const rotating = useRotatingMessage(rotates);
  const text = label ?? (rotates ? rotating : "Loading…");

  return (
    <div role="status" aria-live="polite" className={`${styles.loader} ${styles[size]}`}>
      <svg viewBox="4 12 228 130" aria-hidden className={styles.scene}>
        {/* Floor */}
        <line x1="8" y1="138" x2="228" y2="138" className={styles.floor} />

        {/* Heart monitor on the wall */}
        <g>
          <rect x="102" y="18" width="86" height="44" rx="6" className={styles.monitorScreen} />
          <path d="M110 44h18l4-8 5 16 5-22 5 18 3-4h38" pathLength={100} className={styles.ecgTrack} />
          <path d="M110 44h18l4-8 5 16 5-22 5 18 3-4h38" pathLength={100} className={styles.ecg} />
          <path d="M164 25.2a2.4 2.4 0 0 0-3.5 3.2l3.5 3.3 3.5-3.3a2.4 2.4 0 0 0-3.5-3.2z" className={styles.monitorHeart} />
          <text x="182" y="31" textAnchor="end" className={styles.bpm}>
            72
          </text>
        </g>

        {/* IV stand, bag, drip chamber and tube to the patient's arm */}
        <g>
          <line x1="214" y1="34" x2="214" y2="136" className={styles.pole} />
          <line x1="204" y1="136" x2="224" y2="136" className={styles.pole} />
          <line x1="208" y1="34" x2="220" y2="34" className={styles.pole} />
          <rect x="205" y="38" width="18" height="24" rx="5" className={styles.bag} />
          <rect x="208" y="48" width="12" height="11" rx="3" className={styles.fluid} />
          <rect x="211" y="65" width="6" height="9" rx="2" className={styles.chamber} />
          <circle cx="214" cy="67" r="1.4" className={styles.drop} />
          <path d="M214 74c0 18-14 21-40 19" className={styles.tube} />
        </g>

        {/* Bed */}
        <g>
          <rect x="56" y="78" width="6" height="58" rx="3" className={styles.frame} />
          <rect x="58" y="100" width="132" height="8" rx="3" className={styles.frame} />
          <rect x="70" y="108" width="4" height="22" rx="1" className={styles.frame} />
          <rect x="176" y="108" width="4" height="22" rx="1" className={styles.frame} />
          <circle cx="72" cy="133" r="3" className={styles.wheel} />
          <circle cx="178" cy="133" r="3" className={styles.wheel} />
        </g>

        {/* Patient: pillow, head, and a blanket that rises and falls with each breath */}
        <g>
          <ellipse cx="78" cy="95" rx="13" ry="5" className={styles.pillow} />
          <circle cx="84" cy="88" r="8" className={styles.head} />
          <path d="M81.5 87q1.5 1.2 3 0M86.5 87q1.5 1.2 3 0" className={styles.face} />
          <path d="M84.5 91.5q1.5 1 3 0" className={styles.face} />
          <path d="M94 100c2-8 12-11 26-11h64a4 4 0 0 1 4 4v7z" className={styles.blanket} />
          <path d="M118 94h56" className={styles.blanketFold} />
        </g>

        {/* Doctor at the head of the bed, white coat, stethoscope and clipboard */}
        <g className={styles.doctor}>
          <rect x="20" y="114" width="7" height="22" rx="3" className={styles.trousers} />
          <rect x="31" y="114" width="7" height="22" rx="3" className={styles.trousers} />
          <rect x="16" y="78" width="26" height="42" rx="9" className={styles.coat} />
          <path d="M24 79l5 7 5-7" className={styles.collar} />
          <path d="M23 81v8a6 6 0 0 0 12 0v-8" className={styles.stethoscope} />
          <circle cx="29" cy="96" r="1.8" className={styles.stethoscopeEnd} />
          <circle cx="29" cy="66" r="9" className={styles.doctorFace} />
          <path d="M20 64c0-7 4.5-10 9-10s9 3 9 10c-3-3-6-4-9-4s-6 1-9 4z" className={styles.hair} />
          <circle cx="33" cy="67" r="1.1" className={styles.doctorEye} />
          <path d="M31.5 71q1.5 1 3 0" className={styles.doctorSmile} />
          <path d="M38 86c3 4 5 6 6 8" className={styles.arm} />
          <rect x="40" y="88" width="13" height="17" rx="2" className={styles.clipboard} />
          <rect x="44" y="86.5" width="5" height="3" rx="1" className={styles.clip} />
          <path d="M43 94h7M43 98h7M43 102h4" className={styles.notes} />
        </g>
      </svg>
      <span aria-hidden className={styles.label}>
        {text}
      </span>
      <span className="sr-only">{label ?? "Loading"}</span>
    </div>
  );
}
