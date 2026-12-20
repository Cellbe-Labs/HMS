// HealingLoader: Hospital's own loading mark. The teal cross from the top bar beats gently, a
// soft ring breathes out from it and a heartbeat line draws itself underneath, once every 1.2 s.
// Pure CSS (healing-loader.module.scss): transform, opacity and stroke-dashoffset only. Colours
// are design tokens, so it follows the night-shift theme. With animations turned off (reduced
// motion) the mark stays still and the words say it is loading.
//
//   <HealingLoader />                     medium, "Getting things ready"
//   <HealingLoader size="lg" />           large, for a full page (app start)
//   <HealingLoader size="sm" />           small, for a table or a card
//   <HealingLoader label="Saving bill" />  your own words
import styles from "./healing-loader.module.scss";

export type HealingLoaderSize = "sm" | "md" | "lg";

export const DEFAULT_LOADER_LABEL = "Getting things ready";

export function HealingLoader({ size = "md", label }: { size?: HealingLoaderSize; label?: string }) {
  const text = label ?? DEFAULT_LOADER_LABEL;

  return (
    <div role="status" aria-live="polite" className={`${styles.loader} ${styles[size]}`}>
      <svg viewBox="0 0 160 96" aria-hidden className={styles.mark}>
        {/* A soft ring breathing out from the mark */}
        <circle cx="80" cy="32" r="24" className={styles.ring} />
        <circle cx="80" cy="32" r="24" className={`${styles.ring} ${styles.ringLate}`} />

        {/* The hospital mark: the teal cross from the top bar */}
        <g className={styles.cross}>
          <rect x="60" y="12" width="40" height="40" rx="10" className={styles.tile} />
          <path d="M75 21h10v6h6v10h-6v6H75v-6h-6V27h6z" className={styles.plus} />
        </g>

        {/* The heartbeat line: a faint track and a teal trace drawing across it */}
        <path d={ECG} className={styles.track} />
        <path d={ECG} pathLength={100} className={styles.trace} />
      </svg>
      <span className={styles.label}>{text}</span>
    </div>
  );
}

// Flat, a small P wave, the tall QRS spike, a T wave, then flat again.
const ECG = "M8 80H58l4-4 4 4h5l4-18 5 26 4-8h7l4-5 4 5H152";
