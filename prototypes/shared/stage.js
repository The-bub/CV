// Une scène, un seul contexte WebGL, une seule horloge.
//
// Le canvas couvre le hero : le fond et l'objet sont dessinés ensemble, donc éclairés ensemble. Ce module ne sait
// rien de ce qui est dessiné ; il décide seulement quand on dessine, à quelle résolution, et quand on s'arrête.
//
//   image fixe  -> toujours là au départ, sous le canvas (c'est aussi le repli sans WebGL)
//   mouvement réduit -> une seule image composée, jamais de boucle
//   hors écran / onglet masqué -> boucle coupée ; contexte rendu au bout de 30 s
import { createTitleLight } from "./titleLight";

const RELEASE_AFTER = 30_000;
const q = new URLSearchParams(location.search);
// Réservé aux captures : ?gl=force accepte un rendu logiciel, ?t=12 fige la scène à cet instant.
const FORCE = q.get("gl") === "force";
const PIN = q.has("t") ? Number(q.get("t")) : null;

const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
export const wantsStill = () =>
  reduceQuery.matches || document.documentElement.dataset.motion === "reduced";

export function createStage({ hero, slot, mount, load, onState }) {
  let live = null; // { renderer, scene, canvas }
  let raf = 0;
  let last = 0;
  let time = 0;
  let visible = false;
  let starting = false;
  let dead = false;
  let broken = false;
  let releaseTimer = 0;
  let offPalette = null;
  const light = createTitleLight(hero);

  // --- Rotation à la main : l'objet se laisse regarder, puis revient à sa pose.
  const pose = { yaw: 0, pitch: 0, vy: 0, vp: 0, grab: null };

  // --- Résolution : plafonnée, puis baissée si la machine ne suit pas.
  const small = () => window.innerWidth < 900;
  const maxRatio = () => Math.min(window.devicePixelRatio || 1, small() ? 1.75 : 2);
  let ratio = maxRatio();
  let slow = 0;
  let seen = 0;

  const rectIn = (el) => {
    const o = hero.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };

  const layout = () => {
    light.measure();
    if (!live) return;
    const w = hero.clientWidth;
    const h = hero.clientHeight;
    if (w < 2 || h < 2) return;
    live.renderer.setPixelRatio(ratio);
    live.renderer.setSize(w, h, false);
    live.scene.resize({ w, h, ratio, slot: rectIn(slot), small: small(), textRight: light.right() });
  };

  const draw = () => {
    const l = live.scene.render(time, pose);
    if (l) light.apply(l);
  };

  const govern = (ms) => {
    // moyenne glissante sur les images réellement enchaînées
    if (!ms || ms > 250) return;
    seen++;
    slow += (ms - slow) * 0.06;
    if (seen < 45) return;
    if (slow > 21 && ratio > 0.8) {
      ratio = Math.max(0.8, ratio * 0.82);
      seen = 0;
      slow = 16;
      layout();
    } else if (slow > 48 && seen > 90) {
      // Même au plus bas la machine peine : on garde la dernière image.
      broken = true;
      stop();
    }
  };

  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    // l'horodatage de la première image peut précéder le lancement de la boucle
    const ms = last ? Math.max(0, now - last) : 0;
    last = now;
    const dt = Math.min(ms / 1000, 0.05);
    time += dt;
    if (!pose.grab) {
      const k = Math.exp(-dt * 1.4);
      pose.yaw *= k;
      pose.pitch *= k;
    }
    draw();
    govern(ms);
  };

  const run = () => {
    if (raf || !live || broken || PIN !== null || wantsStill()) return;
    if (!visible || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const release = () => {
    stop();
    if (!live) return;
    const { renderer, scene, canvas } = live;
    live = null;
    scene.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    onState("still");
  };

  const start = async () => {
    if (live || starting || dead || broken) return;
    starting = true;
    const canvas = document.createElement("canvas");
    canvas.className = "px-canvas";
    let renderer = null;
    try {
      // Le contexte d'abord : sans WebGL, three.js n'est même pas téléchargé.
      const context = canvas.getContext("webgl2", {
        antialias: true,
        alpha: false,
        stencil: false,
        powerPreference: "high-performance",
        // Un WebGL émulé par le processeur donnerait 3 images par seconde : l'image fixe est meilleure.
        failIfMajorPerformanceCaveat: !FORCE,
      });
      if (!context) {
        broken = true;
        onState("fallback");
        return;
      }
      const { createRenderer, readPalette, onPalette } = await import("./renderer");
      renderer = createRenderer(canvas, context);
      offPalette ??= onPalette((p) => {
        if (!live) return;
        live.scene.setPalette(p);
        if (!raf) draw();
      });
      const scene = await load({ renderer, palette: readPalette(), small: small() });
      if (dead) {
        scene.dispose();
        renderer.dispose();
        return;
      }
      live = { renderer, scene, canvas };
      canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        if (live?.canvas === canvas) {
          broken = true;
          release();
        }
      });
      mount.append(canvas);
      if (PIN !== null) time = PIN;
      layout();
      draw();
      void canvas.offsetWidth; // valide l'opacité de départ, sinon pas de fondu
      onState("live");
      run();
    } catch (err) {
      // Pas de WebGL (ou trop lent) : l'image fixe reste en place, elle porte la même composition.
      if (FORCE) console.error(err);
      renderer?.dispose();
      broken = true;
      onState("fallback");
    } finally {
      starting = false;
    }
  };

  // --- Écoutes ---------------------------------------------------------------
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    clearTimeout(releaseTimer);
    if (visible) {
      if (armed) start();
      run();
    } else {
      stop();
      releaseTimer = setTimeout(release, RELEASE_AFTER);
    }
  });
  io.observe(hero);

  // Three.js n'est chargé qu'une fois la page utilisable. Sur mobile, au premier geste, ou après un temps mort.
  let armed = false;
  const arm = () => {
    if (armed || dead) return;
    armed = true;
    offArm();
    if (visible) start();
  };
  const gestures = ["scroll", "pointerdown", "keydown", "touchstart"];
  const offArm = () => gestures.forEach((n) => window.removeEventListener(n, arm));
  gestures.forEach((n) => window.addEventListener(n, arm, { passive: true }));
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  let armTimer = 0;
  const afterLoad = () => {
    if (PIN !== null) arm();
    else armTimer = setTimeout(() => idle(arm), small() ? 2500 : 0);
  };
  if (document.readyState === "complete") afterLoad();
  else window.addEventListener("load", afterLoad, { once: true });

  const ro = new ResizeObserver(() => {
    ratio = Math.min(ratio, maxRatio());
    layout();
    if (live && !raf) draw();
  });
  ro.observe(hero);
  document.fonts?.ready.then(() => !dead && light.measure());

  const onVisibility = () => (document.hidden ? stop() : run());
  document.addEventListener("visibilitychange", onVisibility);
  const onReduce = () => {
    if (wantsStill()) {
      stop();
      time = 0;
      pose.yaw = pose.pitch = 0;
      if (live) draw();
    } else run();
  };
  reduceQuery.addEventListener("change", onReduce);
  const down = (e) => {
    if (wantsStill() || !live) return;
    pose.grab = { x: e.clientX, y: e.clientY, yaw: pose.yaw, pitch: pose.pitch };
    slot.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!pose.grab) return;
    pose.yaw = pose.grab.yaw + (e.clientX - pose.grab.x) * 0.0085;
    pose.pitch = Math.max(-0.9, Math.min(0.9, pose.grab.pitch + (e.clientY - pose.grab.y) * 0.005));
  };
  const up = () => {
    if (!pose.grab) return;
    pose.grab = null;
    // ramène au tour le plus proche, sans dérouler toute la rotation
    pose.yaw = Math.atan2(Math.sin(pose.yaw), Math.cos(pose.yaw));
  };
  slot.addEventListener("pointerdown", down);
  slot.addEventListener("pointermove", move);
  slot.addEventListener("pointerup", up);
  slot.addEventListener("pointercancel", up);

  // Prise pour les captures et l'autocritique, absente en usage normal.
  if (FORCE) {
    window.__stage = {
      ready: () => !!live,
      state: () => ({ raf: !!raf, live: !!live, broken, ratio, time }),
      shot(t, yaw = 0, pitch = 0) {
        stop();
        time = t;
        pose.yaw = yaw;
        pose.pitch = pitch;
        draw();
      },
      pause: stop,
      resume: run,
      /** Dessine la scène au format d'une image fixe et la renvoie. */
      still(box) {
        stop();
        time = 0;
        pose.yaw = pose.pitch = 0;
        live.renderer.setPixelRatio(1);
        live.renderer.setSize(box.w, box.h, false);
        live.scene.resize(box);
        live.scene.render(0, pose);
        return live.canvas.toDataURL("image/webp", box.quality ?? 0.82);
      },
    };
  }

  return () => {
    dead = true;
    clearTimeout(releaseTimer);
    clearTimeout(armTimer);
    offArm();
    window.removeEventListener("load", afterLoad);
    io.disconnect();
    ro.disconnect();
    offPalette?.();
    document.removeEventListener("visibilitychange", onVisibility);
    reduceQuery.removeEventListener("change", onReduce);
    slot.removeEventListener("pointerdown", down);
    slot.removeEventListener("pointermove", move);
    slot.removeEventListener("pointerup", up);
    slot.removeEventListener("pointercancel", up);
    release();
  };
}
