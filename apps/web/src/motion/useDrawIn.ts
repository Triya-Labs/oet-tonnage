import { useEffect, type RefObject } from 'react';
import { DRAW_STAGGER_CAP, SKETCH_DRAW_IN, prefersReducedMotion, tokenMs, userHasActed } from './motion';

/** Drawn elements, in DOM (drawing) order: each gets a stagger step `--i` (capped) for `styles/motion.css`. */
const STAGGERED = '.sk-line, .sk-ext, .sk-dim, .sk-cl, .sk-tl, .sk-noz, .sk-bal, .sk-cg, .sk-ins';
/** The strokes that are drawn rather than faded: `motion.css` animates their dash from `--len` to 0. */
const STROKES = '.sk-line, .sk-ext, .sk-dim line';

/** A stroke's length on screen in px: the path's own length times the scale of its coordinate system. */
function screenLength(node: SVGElement): number | undefined {
  const geometry = node as Partial<SVGGeometryElement>;
  const m = geometry.getScreenCTM?.();
  if (!m || typeof geometry.getTotalLength !== 'function') return undefined;
  const length = geometry.getTotalLength() * Math.hypot(m.a, m.b);
  return Number.isFinite(length) && length > 0 ? length : undefined;
}

/**
 * Draws the sketch in when a different equipment opens (UI-DESIGN §3: the one entrance animation, kept because it
 * shows which equipment is now drawn). Marks `root` with `data-draw` for `--dur-draw` + the stagger; the CSS does
 * the rest (a dash of the stroke's screen length, `--len`, moved by `stroke-dashoffset`; see `motion.css` for
 * why not `pathLength`). Skipped before the person's first key or click (no
 * animation on page load), under reduced motion, and when `SKETCH_DRAW_IN` is off.
 */
export function useDrawIn(root: RefObject<HTMLElement | null>, equipmentId: string | null | undefined): void {
  useEffect(() => {
    const el = root.current;
    if (!SKETCH_DRAW_IN || !el || !equipmentId) return;
    const total = tokenMs('--dur-draw');
    if (total <= 0 || prefersReducedMotion() || !userHasActed()) return;
    let i = 0;
    for (const node of el.querySelectorAll<SVGElement>(STAGGERED)) {
      node.style.setProperty('--i', String(Math.min(i, DRAW_STAGGER_CAP)));
      i += 1;
    }
    for (const node of el.querySelectorAll<SVGElement>(STROKES)) {
      const length = screenLength(node);
      if (length !== undefined) node.style.setProperty('--len', `${length.toFixed(2)}px`);
    }
    // Restart: a second switch within the first one's run must replay from the start.
    el.removeAttribute('data-draw');
    void el.getBoundingClientRect();
    el.setAttribute('data-draw', 'on');
    const timer = setTimeout(
      () => {
        el.removeAttribute('data-draw');
      },
      total + DRAW_STAGGER_CAP * tokenMs('--draw-stagger') + 60,
    );
    return () => {
      clearTimeout(timer);
      el.removeAttribute('data-draw');
    };
  }, [root, equipmentId]);
}
