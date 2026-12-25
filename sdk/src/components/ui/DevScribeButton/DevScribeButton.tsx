import { useEffect, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Wordmark } from "../Wordmark";
import styles from "./DevScribeButton.module.css";

export interface DevScribeButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Overrides the default "Zidl" label. */
  children?: ReactNode;
  /** Exactly three CSS colors for the moving gradient layers. */
  gradientColors?: [string, string, string];
  /** Opacity of the static noise overlay (0–1). */
  noiseIntensity?: number;
  /** Movement speed of the gradient point (px per frame-ish). */
  speed?: number;
  /** Pause the animation. Also paused automatically under prefers-reduced-motion. */
  animating?: boolean;
}

const DEFAULT_COLORS: [string, string, string] = [
  "rgb(255, 100, 150)",
  "rgb(100, 150, 255)",
  "rgb(255, 200, 100)",
];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animated Zidl trigger button. A point drifts around the button, bouncing
 * off the edges with a fresh random 360° heading, and three radial-gradient
 * layers plus a top strip follow it at different multipliers — a vanilla-RAF
 * port of the framer-motion NoiseBackground so the SDK adds no dependency.
 */
export default function DevScribeButton({
  children,
  gradientColors = DEFAULT_COLORS,
  noiseIntensity = 0.2,
  speed = 0.045,
  animating = true,
  className,
  style,
  ...rest
}: DevScribeButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !animating || prefersReducedMotion()) return;

    const rand = () => {
      const angle = Math.random() * Math.PI * 2;
      const magnitude = speed * (0.5 + Math.random() * 0.5);
      return { x: Math.cos(angle) * magnitude, y: Math.sin(angle) * magnitude };
    };

    const rect = el.getBoundingClientRect();
    let px = rect.width / 2;
    let py = rect.height / 2;
    let vel = rand();
    let lastTurn = 0;
    let raf = 0;

    const apply = () => {
      el.style.setProperty("--x", `${px}px`);
      el.style.setProperty("--y", `${py}px`);
      el.style.setProperty("--strip-x", `${px * 0.1 - 50}px`);
    };
    apply();

    const tick = (time: number) => {
      const r = el.getBoundingClientRect();
      const maxX = r.width;
      const maxY = r.height;
      const padding = 20;
      const delta = 16; // approximate frame time (ms)

      // Random heading change every 3–5s — longer glides read as calmer/smoother.
      if (time - lastTurn > 3000 + Math.random() * 2000) {
        vel = rand();
        lastTurn = time;
      }

      let nx = px + vel.x * delta;
      let ny = py + vel.y * delta;

      // On hitting an edge, pick a completely new 360° direction.
      if (
        nx < padding ||
        nx > maxX - padding ||
        ny < padding ||
        ny > maxY - padding
      ) {
        vel = rand();
        lastTurn = time;
        nx = Math.max(padding, Math.min(maxX - padding, nx));
        ny = Math.max(padding, Math.min(maxY - padding, ny));
      }

      px = nx;
      py = ny;
      apply();
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animating, speed]);

  return (
    <button
      ref={ref}
      className={`${styles.button}${className ? ` ${className}` : ""}`}
      style={
        {
          "--c1": gradientColors[0],
          "--c2": gradientColors[1],
          "--c3": gradientColors[2] ?? gradientColors[0],
          "--noise-opacity": noiseIntensity,
          ...style,
        } as React.CSSProperties
      }
      {...rest}
    >
      <span className={`${styles.layer} ${styles.layer1}`} />
      <span className={`${styles.layer} ${styles.layer2}`} />
      <span className={`${styles.layer} ${styles.layer3}`} />
      <span className={styles.strip} />
      <span className={styles.noise} />
      <span className={styles.glass} />
      <span className={styles.content}>
        {children ?? <span className={styles.contentText}><Wordmark height={15} /></span>}
      </span>
    </button>
  );
}
