import { useEffect, useRef, useState } from "react";
import { frameOf, isSmall, STILL } from "../hero/frame";

// One picture per palette and format, drawn from the scene itself by
// scripts/render-hero-stills.mjs. Only the one on screen is downloaded.
const FILES = import.meta.glob("../hero/still/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
const palette = () => document.documentElement.dataset.palette || "sapin";

/**
 * The hero's composed still: first paint, and the whole picture when there is no
 * WebGL. Placed exactly where the scene will draw, so the canvas can fade in
 * over it without anything moving.
 */
export default function HeroStill({ hero, slot }) {
  const ref = useRef(null);
  const [src, setSrc] = useState("");

  useEffect(() => {
    const place = () => {
      const format = isSmall() ? "phone" : "wide";
      const o = hero.current.getBoundingClientRect();
      const r = slot.current.getBoundingClientRect();
      const { S, cx, cy } = frameOf(
        { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height },
        isSmall(),
      );
      const k = STILL[format];
      Object.assign(ref.current.style, {
        left: `${cx - k.l * S}px`,
        top: `${cy - k.t * S}px`,
        width: `${(k.l + k.r) * S}px`,
        height: `${(k.t + k.b) * S}px`,
      });
      setSrc(FILES[`../hero/still/${palette()}-${format}.webp`] || "");
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(hero.current);
    const mo = new MutationObserver(place);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-palette"],
    });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [hero, slot]);

  return (
    <img
      className="hero__still"
      ref={ref}
      src={src || undefined}
      alt=""
      decoding="async"
    />
  );
}
