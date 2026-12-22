// Le hero n'a qu'un contexte WebGL et qu'une horloge.
//
// Le canvas couvre le hero : le fond et l'objet sont dessinés ensemble, donc éclairés ensemble. Ce module ne sait
// rien de ce qui est dessiné (voir scene.js) ; il décide quand on dessine, à quelle résolution, et quand on s'arrête.
//
//   image fixe  -> toujours là au départ, sous le canvas (c'est aussi le repli sans WebGL)
//   mouvement réduit -> une seule image composée, jamais de boucle
//   hors écran / onglet masqué -> boucle coupée ; contexte rendu au bout de 30 s
import { holdStill, onHoldStill } from "../lib/motion";
import { isSmall } from "./frame";
import { createGovernor } from "./governor";
import { createTitleLight } from "./titleLight";

const RELEASE_AFTER = 30_000;
const LIGHT_UP = 0.8; // secondes pour que la lumière monte sur le titre, comme le canvas en fondu

// Serveur de développement seulement, absent du site construit : ?gl=force accepte un rendu logiciel, ?t=12 fige la
// scène à cet instant. Sert aux captures et à scripts/render-hero-stills.mjs.
const param = (name) => new URLSearchParams(location.search).get(name);
const FORCE = import.meta.env.DEV && param("gl") === "force";
const PIN = import.meta.env.DEV && param("t") !== null ? Number(param("t")) : null;

/** À créer une fois le titre en place : la position de chaque lettre est mesurée ici. */
export function createStage({ hero, slot, mount, onState }) {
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
  const pose = { yaw: 0, pitch: 0, grab: null };

  const maxRatio = () => Math.min(window.devicePixelRatio || 1, isSmall() ? 1.75 : 2);
  const governor = createGovernor(maxRatio());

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
    live.renderer.setPixelRatio(governor.ratio());
    live.renderer.setSize(w, h, false);
    live.scene.resize({ w, h, slot: rectIn(slot), small: isSmall(), textRight: light.right() });
  };

  const draw = () => {
    const lightAt = live.scene.render(time, pose);
    light.apply(lightAt, holdStill() || PIN !== null ? 1 : Math.min(1, time / LIGHT_UP));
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
    const verdict = FORCE ? null : governor.frame(ms); // un rendu logiciel demandé exprès serait toujours trop lent
    if (verdict === "resize") layout();
    else if (verdict === "stop") {
      // Même au plus bas la machine peine : on garde la dernière image.
      broken = true;
      stop();
    }
  };

  const run = () => {
    if (raf || !live || broken || PIN !== null || holdStill()) return;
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
    canvas.className = "hero__canvas";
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
      const [{ createRenderer, readPalette, onPalette }, { default: createScene }] = await Promise.all([
        import("./renderer"),
        import("./scene"),
      ]);
      renderer = createRenderer(canvas, context);
      offPalette ??= onPalette((p) => {
        if (!live) return;
        live.scene.setPalette(p);
        if (!raf) draw();
      });
      const scene = await createScene({ renderer, palette: readPalette(), small: isSmall() });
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
      if (!visible) releaseTimer = setTimeout(release, RELEASE_AFTER);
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
    else armTimer = setTimeout(() => idle(arm), isSmall() ? 2500 : 0);
  };
  if (document.readyState === "complete") afterLoad();
  else window.addEventListener("load", afterLoad, { once: true });

  const ro = new ResizeObserver(() => {
    governor.cap(maxRatio());
    layout();
    if (live && !raf) draw();
  });
  ro.observe(hero);
  document.fonts?.ready.then(() => !dead && light.measure());

  const onVisibility = () => (document.hidden ? stop() : run());
  document.addEventListener("visibilitychange", onVisibility);
  const offHold = onHoldStill(() => {
    if (holdStill()) {
      stop();
      time = 0;
      pose.yaw = pose.pitch = 0;
      if (live) draw();
    } else run();
  });
  const down = (e) => {
    if (holdStill() || !live) return;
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

  // Prise pour les captures : serveur de développement et ?gl=force seulement.
  if (FORCE) {
    window.__stage = {
      ready: () => !!live,
      state: () => ({ raf: !!raf, live: !!live, broken, ratio: governor.ratio(), time }),
      shot(t, yaw = 0, pitch = 0) {
        stop();
        time = t;
        pose.yaw = yaw;
        pose.pitch = pitch;
        light.apply(live.scene.render(time, pose));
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
    offHold();
    slot.removeEventListener("pointerdown", down);
    slot.removeEventListener("pointermove", move);
    slot.removeEventListener("pointerup", up);
    slot.removeEventListener("pointercancel", up);
    release();
    light.clear();
  };
}
