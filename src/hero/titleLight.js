// Le titre reçoit la lumière de la scène : même source, même position, même intensité que le fond et l'objet.
// La scène donne la lumière en pixels du hero ; chaque glyphe calcule ce qu'il en reçoit.

export function createTitleLight(hero) {
  const glyphs = [...hero.querySelectorAll(".hero__g")];
  const last = new Int16Array(glyphs.length).fill(-1);
  let boxes = [];
  let right = 0;

  // Mesuré à chaque changement de taille, jamais par image : lire un rectangle dans une boucle qui écrit des styles
  // force le navigateur à recalculer la page.
  const measure = () => {
    const o = hero.getBoundingClientRect();
    right = 0;
    boxes = glyphs.map((g) => {
      const r = g.getBoundingClientRect();
      right = Math.max(right, r.right - o.left);
      return [r.left - o.left + r.width / 2, r.top - o.top + r.height / 2];
    });
  };

  /** lightAt(x, y) => 0..1 ; gain la fait monter à l'allumage. */
  const apply = (lightAt, gain = 1) => {
    for (let i = 0; i < glyphs.length; i++) {
      const [x, y] = boxes[i];
      // 32 paliers : en dessous, l'écart est invisible et coûterait un repaint.
      const v = Math.round(Math.min(1, Math.max(0, lightAt(x, y) * gain)) * 32);
      if (v !== last[i]) {
        last[i] = v;
        glyphs[i].style.setProperty("--lit", v / 32);
      }
    }
  };

  const clear = () => glyphs.forEach((g) => g.style.removeProperty("--lit"));

  measure();
  return { measure, apply, clear, right: () => right };
}
