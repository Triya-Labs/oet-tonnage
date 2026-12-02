// Motion layer (ADR-0103, UI-DESIGN §3): shared switches for the animations that answer the user's own actions.
// Durations are the CSS tokens (`--dur-*`), read here only where script drives the animation; under
// `prefers-reduced-motion` the tokens are 0, so every script animation is skipped and the final state shows.

/**
 * Sketch draw-in on opening or switching equipment (UI-DESIGN §3). Set to `false` to drop it (review issue #173):
 * the hook then never marks the sketch and the `[data-draw]` rules in `styles/motion.css` stay inert.
 */
export const SKETCH_DRAW_IN = true;

/** The longest stagger step index: a busy sketch still finishes within `--dur-draw` + this × `--draw-stagger`. */
export const DRAW_STAGGER_CAP = 20;

let acted = false;
let tracking = false;

/** Starts listening for the first pointer or key press: nothing moves before it (no animation on page load). */
export function trackUserAction(): void {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  const mark = () => {
    acted = true;
    document.removeEventListener('pointerdown', mark, true);
    document.removeEventListener('keydown', mark, true);
  };
  document.addEventListener('pointerdown', mark, true);
  document.addEventListener('keydown', mark, true);
}

/** True once the person has pressed a key or clicked since the page loaded. */
export function userHasActed(): boolean {
  trackUserAction();
  return acted;
}

/** Test hook: forget the interaction. */
export function resetUserActed(): void {
  acted = false;
  tracking = false;
  trackUserAction();
}

/** `prefers-reduced-motion: reduce`: script animations are skipped and the delta chip stays. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

/** A duration token (`--dur-tick`, …) in ms; 0 when absent or unparsable. */
export function tokenMs(name: string): number {
  if (typeof document === 'undefined') return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return 0;
  return raw.endsWith('ms') ? n : raw.endsWith('s') ? n * 1000 : 0;
}

trackUserAction();
