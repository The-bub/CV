import { useEffect, useRef, useState } from "react";
import { scrollTo } from "../../src/lib/scroll";
import Still from "./Still";
import portrait from "../../src/assets/eliot-bedel-2026-v2.jpg";

// Même contenu, mot pour mot, que src/components/Hero.jsx (ses constantes ne sont pas exportées).
const CV_URL = "/eliot-bedel-cv.pdf";
const STATS = [
  { k: "9", v: "ans IT & cybersécurité" },
  { k: "3", v: "ans en sécurité offensive" },
  { k: "2×", v: "2ᵉ place en CTF" },
];
const TITLE = [{ text: "De l'offensive" }, { text: "à la gouvernance", thin: true }];

const Glyphs = ({ text }) =>
  [...text].map((ch, i) =>
    ch === " " ? (
      " "
    ) : (
      <span className="hero__g" key={i}>
        {ch}
      </span>
    ),
  );

export default function Hero({ id, loadScene }) {
  const heroRef = useRef(null);
  const slotRef = useRef(null);
  const mountRef = useRef(null);
  const [state, setState] = useState("still");

  useEffect(() => {
    let off = null;
    let gone = false;
    // three.js reste hors du premier chargement : la page est lisible sans lui.
    const load = async (ctx) => (await loadScene()).default(ctx);
    import("./stage").then(({ createStage }) => {
      if (gone) return;
      off = createStage({
        hero: heroRef.current,
        slot: slotRef.current,
        mount: mountRef.current,
        load,
        onState: setState,
      });
    });
    return () => {
      gone = true;
      off?.();
    };
  }, [loadScene]);

  return (
    <section className="hero px" id="accueil" ref={heroRef} data-state={state}>
      <div className="px-stage" aria-hidden="true">
        <Still id={id} hero={heroRef} slot={slotRef} />
        <div ref={mountRef} />
      </div>
      <div className="hero__wrap">
        <div className="hero__topline">
          <span className="meta">Curriculum vitæ · 2026</span>
          <span className="meta">Nantes, France · Disponible</span>
        </div>

        <div className="hero__body">
          <div className="hero__content">
            <h1 className="hero__title" aria-label="De l'offensive à la gouvernance">
              {TITLE.map(({ text, thin }) => (
                <span className="line" key={text} aria-hidden="true">
                  <span className={thin ? "thin" : undefined}>
                    <Glyphs text={text} />
                  </span>
                </span>
              ))}
            </h1>
            <p className="hero__role">Ingénieur cybersécurité</p>
            <p className="hero__lead">
              J'extrais le <span className="serif">signal</span> du bruit. Je traduis la
              complexité technique en risques métier actionnables.
            </p>
            <div className="hero__foot">
              <dl className="hero__stats">
                {STATS.map((s) => (
                  <div className="hstat" key={s.k}>
                    <dt>{s.k}</dt>
                    <dd>{s.v}</dd>
                  </div>
                ))}
              </dl>
              <div className="hero__actions">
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

          <div className="hero__stage">
            <div className="hero__object" ref={slotRef} aria-hidden="true" />
            <div className="hero__specimen">
              <div className="hero__id">
                <span className="hero__id-name">Eliot Bedel</span>
                <span className="meta">Nantes · Disponible</span>
              </div>
              <figure className="hero__portrait">
                <img src={portrait} alt="Portrait d'Eliot Bedel" width="1448" height="1086" />
              </figure>
            </div>
          </div>
        </div>

        <button
          className="hero__scroll"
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
