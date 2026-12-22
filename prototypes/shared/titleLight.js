// Le titre reçoit la lumière de la scène : même source, même position, même intensité que le fond et l'objet.
// La scène donne la lumière en pixels du hero ; chaque glyphe calcule ce qu'il en reçoit.

export function createTitleLight(hero) {
  const glyphs = [...hero.querySelectorAll(".hero__g")];
  const last = new Int16Array(glyphs.length).fill(-1);
  let boxes = [];
  let right = 0;

  const measure = () => {
    const o = hero.getBoundingClientRect();
    right = 0;
    boxes = glyphs.map((g) => {
      const r = g.getBoundingClientRect();
      right = Math.max(right, r.right - o.left);
      return [r.left - o.left + r.width / 2, r.top - o.top + r.height / 2];
    });
  };

  /** light = { x, y, reach, power } ou une fonction (x, y) => 0..1 */
  const apply = (light) => {
    for (let i = 0; i < glyphs.length; i++) {
      const [x, y] = boxes[i];
      let v;
      if (typeof light === "function") v = light(x, y);
      else {
        const dx = (x - light.x) / light.reach;
        const dy = (y - light.y) / light.reach;
        v = light.power / (1 + dx * dx + dy * dy);
      }
      // 32 paliers : en dessous, l'écart est invisible et coûterait un repaint.
      const q = Math.round(Math.min(1, Math.max(0, v)) * 32);
      if (q !== last[i]) {
        last[i] = q;
        glyphs[i].style.setProperty("--lit", q / 32);
      }
    }
  };

  measure();
  return { measure, apply, right: () => right };
}
