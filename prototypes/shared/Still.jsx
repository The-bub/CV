import { useEffect, useRef, useState } from "react";
import { frameOf, isSmall, STILL } from "./frames";

// Une image par scène, par palette et par format. Seule celle qui sert est téléchargée.
const FILES = import.meta.glob("../*/still/*.webp", { eager: true, query: "?url", import: "default" });
const palette = () => document.documentElement.dataset.palette || "sapin";

/** Image fixe du hero : premier affichage, puis repli sans WebGL. Posée exactement où la scène dessinera. */
export default function Still({ id, hero, slot }) {
  const ref = useRef(null);
  const [src, setSrc] = useState("");

  useEffect(() => {
    const place = () => {
      const phone = isSmall();
      const o = hero.current.getBoundingClientRect();
      const r = slot.current.getBoundingClientRect();
      const { S, cx, cy } = frameOf(id, { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }, phone);
      const k = STILL[phone ? "phone" : "wide"];
      Object.assign(ref.current.style, {
        left: `${cx - k.l * S}px`,
        top: `${cy - k.t * S}px`,
        width: `${(k.l + k.r) * S}px`,
        height: `${(k.t + k.b) * S}px`,
      });
      setSrc(FILES[`../${id}/still/${palette()}-${phone ? "phone" : "wide"}.webp`] || "");
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(hero.current);
    const mo = new MutationObserver(place);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-palette"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [id, hero, slot]);

  return <img className="px-still" ref={ref} src={src || undefined} alt="" decoding="async" />;
}
