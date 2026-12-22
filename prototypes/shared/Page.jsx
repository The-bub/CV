import { useEffect } from "react";
import GrainOverlay from "../../src/components/GrainOverlay";
import SmoothScroll from "../../src/components/SmoothScroll";
import Nav from "../../src/components/Nav";
import Manifesto from "../../src/components/Manifesto";
import Experience from "../../src/components/Experience";
import Skills from "../../src/components/Skills";
import Certifications from "../../src/components/Certifications";
import Education from "../../src/components/Education";
import Contact from "../../src/components/Contact";
import Hero from "./Hero";

/** La vraie page, sans le loader : seul le hero change. */
export default function Page({ id, loadScene }) {
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && e.target.classList.add("is-in")),
      { threshold: 0.06 },
    );
    document.querySelectorAll("main .section").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  return (
    <>
      <a className="skip-link" href="#accueil">
        Aller au contenu
      </a>
      <GrainOverlay />
      <Nav />
      <SmoothScroll paused={false}>
        <main>
          <Hero id={id} loadScene={loadScene} />
          <Manifesto />
          <Experience />
          <Skills />
          <Certifications />
          <Education />
          <Contact />
        </main>
      </SmoothScroll>
    </>
  );
}
