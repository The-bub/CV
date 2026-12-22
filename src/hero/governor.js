// Résolution de rendu : on part du maximum utile et on descend si la machine ne suit pas.
//
// La mesure est une médiane sur des fenêtres de 0,8 s : un accroc isolé (compilation, ramasse-miettes) ne compte pas.
// Si une baisse n'accélère rien, la cadence est imposée d'ailleurs (mode économie d'énergie à 30 images par seconde) :
// on rend alors la pleine résolution et on n'y touche plus.
const WINDOW = 800; // ms
const SMOOTH = 21; // au-dessus, la cible de 60 images par seconde est manquée
const HOPELESS = 48;
const FLOOR = 0.8;

export function createGovernor(max) {
  let ratio = max;
  let times = [];
  let sum = 0;
  let before = 0;
  let settled = false;

  return {
    ratio: () => ratio,
    /** L'écran a changé : jamais plus fin que lui. */
    cap: (m) => {
      max = m;
      ratio = Math.min(ratio, m);
    },
    /** Reçoit la durée d'une image. Renvoie "resize" si la résolution change, "stop" s'il faut renoncer. */
    frame(ms) {
      if (settled || !ms) return null;
      times.push(ms);
      sum += ms;
      if (sum < WINDOW || times.length < 3) return null;
      const median = times.sort((a, b) => a - b)[times.length >> 1];
      times = [];
      sum = 0;
      if (median > HOPELESS && ratio <= FLOOR) return "stop";
      if (before && median > before * 0.92 && median <= HOPELESS) {
        settled = true;
        ratio = max;
        return "resize";
      }
      before = 0;
      if (median <= SMOOTH || ratio <= FLOOR) return null;
      before = median;
      ratio = median > HOPELESS ? FLOOR : Math.max(FLOOR, ratio * 0.7);
      return "resize";
    },
  };
}
