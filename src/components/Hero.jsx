import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { gsap, prefersReducedMotion } from "../lib/gsap";
import { scrollTo } from "../lib/scroll";
import HeroStill from "./HeroStill";
import portrait from "../assets/eliot-bedel-2026-v2.jpg";

const CV_URL = "/eliot-bedel-cv.pdf";

const STATS = [
  { k: "9", v: "ans IT & cybersécurité" },
  { k: "3", v: "ans en sécurité offensive" },
  { k: "2×", v: "2ᵉ place en CTF" },
];

// The signature. Split per glyph so each letter can arrive out of registration
// and be lit individually by the hero's sun — every glyph is its own measuring
// point. `thin` marks the Fraunces italic segment.
//
// It carries the argument, not the job title: "Ingénieur cybersécurité" is a
// category shared with tens of thousands of profiles, and it stays available on
// the role line below.
//
// It also is not "Vision 360° du risque cyber", which this replaced: a claim no
// competitor would ever deny is a claim that transmits nothing, and it was the
// verbal twin of the padlock icons the art direction refuses. The hinge is the
// one thing here that cannot be copied without lying — a pentester cannot claim
// gouvernance, a GRC consultant cannot claim offensive. "Vision 360°" survives
// where it is earned by data, in the §01 stat.
//
// The two-register split finally lands on a real seam: two poles, two voices.
// Across "Vision 360°" / "du risque cyber" it was cutting a noun from its own
// genitive complement, so the contrast meant nothing.
const TITLE_LINES = [
  [{ text: "De l'offensive" }],
  [{ text: "à la gouvernance", thin: true }],
];
const TITLE_TEXT = "De l'offensive à la gouvernance";

// Deterministic per-glyph jitter. Not Math.random: the offsets must survive a
// re-render, or a second render would reshuffle a running animation.
const jitter = (i, k) => {
  const n = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return n - Math.floor(n);
};

/** Flatten the lines into positioned glyph descriptors, numbered across the whole title. */
function buildGlyphs() {
  let n = 0;
  return TITLE_LINES.map((segments) =>
    segments.map((seg) => ({
      thin: seg.thin,
      chars: [...seg.text].map((ch) => ({ ch, i: n++ })),
    })),
  );
}

// Spaces stay plain text nodes rather than glyph spans: an inline-block holding
// only a space collapses to zero width, and an &nbsp; would put U+00A0 into the
// text layer, so copy-paste and find-in-page would miss a typed space.
const isSpace = (ch) => ch === " ";

export default function Hero({ ready }) {
  const rootRef = useRef(null);
  const slotRef = useRef(null);
  const mountRef = useRef(null);
  const lines = useMemo(buildGlyphs, []);
  // Has the title landed? And what is on stage: "still" | "live" | "fallback".
  const [settled, setSettled] = useState(false);
  const [sceneState, setSceneState] = useState("still");

  // ---- Arrival: the title resolves out of misregistration -------------------
  useLayoutEffect(() => {
    if (prefersReducedMotion()) {
      if (ready) setSettled(true);
      return;
    }
    const el = rootRef.current;
    if (!el) return;

    const glyphs = el.querySelectorAll(".hero__g");
    const ins = el.querySelectorAll("[data-in]");

    // Animating filter on 22 glyphs at once is the expensive half of the
    // resolve, and on a phone the glyphs are small enough that the blur barely
    // reads — so small screens get the same choreography without it rather than
    // a janky version of it.
    const blurAffordable = window.matchMedia("(min-width: 640px)").matches;

    // Pre-state, not a resting state: the CSS default is the finished
    // composition, so a failed script leaves the hero readable and aligned.
    const scatter = {
      yPercent: (i) => 60 + jitter(i, 1) * 70,
      xPercent: (i) => (jitter(i, 2) - 0.5) * 44,
      rotate: (i) => (jitter(i, 3) - 0.5) * 13,
      opacity: 0,
      willChange: blurAffordable ? "transform, filter" : "transform",
    };
    if (blurAffordable) {
      scatter.filter = (i) => `blur(${4 + jitter(i, 4) * 7}px)`;
    }

    if (!ready) {
      gsap.set(glyphs, scatter);
      gsap.set(ins, { opacity: 0, y: 24 });
      return;
    }

    const tl = gsap.timeline({
      delay: 0.12,
      onComplete: () => setSettled(true),
    });
    tl.to(glyphs, {
      yPercent: 0,
      xPercent: 0,
      rotate: 0,
      ...(blurAffordable ? { filter: "blur(0px)" } : null),
      opacity: 1,
      // Was 1.15s / 0.021 stagger, which put the last glyph at ~4.3s on a first
      // visit once the loader is counted — a fifth of the attention budget spent
      // watching letters unscramble.
      duration: 0.8,
      ease: "expo.out",
      stagger: { each: 0.012, from: "random" },
      // Blur is the expensive half of this; drop the hint the moment it lands
      // so 23 glyphs are not left promoted to their own layers for the session.
      onComplete: () => gsap.set(glyphs, { clearProps: "filter,willChange" }),
    });
    // Absolute position, not relative to the glyph tween: chained off the end of
    // the resolve, the CV button waited on 22 letters it has nothing to do with
    // and landed ~6.1s after load. It now rides alongside them.
    tl.to(
      ins,
      { opacity: 1, y: 0, duration: 0.9, ease: "power3.out", stagger: 0.07 },
      0.15,
    );
    return () => tl.kill();
  }, [ready]);

  // ---- The scene: wall, sextant and the light they share with the title ------
  // Created only once the arrival has landed: the stage measures every glyph to
  // light it, and a scattered glyph would be measured where it is not. It also
  // keeps shader compilation out of the title's animation. Until then, and
  // whenever WebGL is missing, <HeroStill> shows the same composition.
  useEffect(() => {
    if (!settled) return;
    let stop = null;
    let gone = false;
    import("../hero/stage").then(({ createStage }) => {
      if (gone) return;
      stop = createStage({
        hero: rootRef.current,
        slot: slotRef.current,
        mount: mountRef.current,
        onState: setSceneState,
      });
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [settled]);

  return (
    <section
      className="hero"
      id="accueil"
      ref={rootRef}
      data-scene={sceneState}
    >
      {/* Behind all the content. The canvas covers the whole hero, so the wall
          and the instrument are drawn together, under one light. */}
      <div className="hero__scene" aria-hidden="true">
        <HeroStill hero={rootRef} slot={slotRef} />
        <div ref={mountRef} />
      </div>
      <div className="hero__wrap">
        {/* "Eliot Bedel" is already the nav wordmark 30px above, and "Portfolio"
            competes with the CV noun used in <title>, OG and JSON-LD. */}
        <div className="hero__topline" data-in>
          <span className="meta">Curriculum vitæ · 2026</span>
          <span className="meta">Nantes, France · Disponible</span>
        </div>

        {/* Two columns from here down: the argument and the call to action on
            the left, the instrument standing on the right. The title is sized
            to its own column (container query in the CSS), so it can never spill
            into the stage. */}
        <div className="hero__body">
          <div className="hero__content">
        {/* The glyph spans would be announced letter by letter by some screen
            readers, so the accessible name is set once on the heading and the
            decorative split is hidden from the tree. */}
        <h1 className="hero__title" aria-label={TITLE_TEXT}>
          {lines.map((segments, li) => (
            <span className="line" key={li} aria-hidden="true">
              {segments.map((seg, si) => (
                <span className={seg.thin ? "thin" : undefined} key={si}>
                  {seg.chars.map(({ ch, i }) =>
                    isSpace(ch) ? (
                      " "
                    ) : (
                      <span className="hero__g" key={i}>
                        {ch}
                      </span>
                    ),
                  )}
                </span>
              ))}
              {/* Keeps the two lines separated in textContent, so copy-paste and
                  find-in-page get "Une vision 360° du risque cyber" rather than
                  the joined string. Collapses at the end of a block line. */}
              {li === 0 ? " " : null}
            </span>
          ))}
        </h1>

        {/* Just the category now: the hinge moved up into the H1. It used to
            carry both, which meant the site's most informative sentence sat in
            14px tracked uppercase mono — and was `display:none`d on phones, the
            primary device, deleting the differentiator exactly where it was
            needed most. */}
        <p className="hero__role" data-in>
          Ingénieur cybersécurité
        </p>

        {/* The closing clause moved up to the role line; kept here it would
            repeat verbatim 40px below itself. */}
        <p className="hero__lead" data-in>
          J'extrais le <span className="serif">signal</span> du bruit. Je
          traduis la complexité technique en risques métier actionnables.
        </p>

        <div className="hero__foot">
          <dl className="hero__stats" data-in>
            {STATS.map((s) => (
              <div className="hstat" key={s.k}>
                <dt>{s.k}</dt>
                <dd>{s.v}</dd>
              </div>
            ))}
          </dl>

          <div className="hero__actions" data-in>
            <a className="btn btn--solid" href={CV_URL} download>
              Télécharger le CV
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                <path
                  d="M6.5 1.5V9M6.5 9L3.5 6M6.5 9L9.5 6M2 11h9"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
            <span className="meta">PDF · optimisé ATS</span>
          </div>
        </div>
          </div>

          {/* The stage: the sextant standing at full height, and the person shown
              small beneath it as a labelled specimen. The slot draws nothing: it
              tells the scene where the instrument goes, and takes the drag. */}
          <div className="hero__stage">
            <div className="hero__object" ref={slotRef} aria-hidden="true" />

            <div className="hero__specimen" data-in>
              <div className="hero__id">
                <span className="hero__id-name">Eliot Bedel</span>
                <span className="meta">Nantes · Disponible</span>
              </div>
              <figure className="hero__portrait">
                <img
                  src={portrait}
                  alt="Portrait d'Eliot Bedel"
                  width="1448"
                  height="1086"
                />
              </figure>
            </div>
          </div>
        </div>

        <button
          className="hero__scroll"
          data-in
          onClick={() => scrollTo("#approche")}
          aria-label="Défiler vers l'approche"
        >
          <span className="line-y" />
          <span className="meta">Défiler</span>
        </button>
      </div>
    </section>
  );
}
