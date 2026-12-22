// Motion preference.
//
// The full animated experience is the default on every machine. The OS
// `prefers-reduced-motion` setting is deliberately NOT consulted: a large share
// of desktops (Windows in particular) report `reduce` without the owner ever
// asking for it, which used to blank the loader and every reveal on this site.
//
// The visitor-facing toggle that used to drive this was removed on request, so
// `data-motion` is now always "full" and `isReduced()` always false. The
// plumbing is kept because Reveal, SmoothScroll and Manifesto all branch on it:
// setting `data-motion="reduced"` on <html> still calms the whole site, which is
// the hook to reach for if a control is ever wanted back.
//
// The one place the OS setting IS consulted is the hero scene, through
// `holdStill()`: it is the site's only perpetual animation besides the scroll
// cue, and perpetual motion nobody can stop is a WCAG 2.2.2 Level A failure.

const KEY = "cv-motion";
const listeners = new Set();

/** True when the visitor has asked for reduced motion. */
export const isReduced = () =>
  typeof document !== "undefined" &&
  document.documentElement.dataset.motion === "reduced";

export function setReduced(reduced) {
  document.documentElement.dataset.motion = reduced ? "reduced" : "full";
  try {
    localStorage.setItem(KEY, reduced ? "reduced" : "full");
  } catch {
    // private mode / storage disabled — the choice just won't persist
  }
  listeners.forEach((fn) => fn(reduced));
}

/** Subscribe to changes. Returns an unsubscribe function. */
export function onMotionChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const osReduce =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

/** True when the hero scene must show one composed frame and nothing else. */
export const holdStill = () => isReduced() || !!osReduce?.matches;

/** Subscribe to either source of `holdStill`. Returns an unsubscribe function. */
export function onHoldStill(fn) {
  const off = onMotionChange(fn);
  osReduce?.addEventListener("change", fn);
  return () => {
    off();
    osReduce?.removeEventListener("change", fn);
  };
}
