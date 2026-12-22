// Dessine les images fixes du hero (premier affichage et repli sans WebGL) à partir de la scène elle-même.
// À relancer après tout changement de la scène, d'une palette ou de src/hero/frame.js.
//   npm run dev   puis   node scripts/render-hero-stills.mjs
// Demande playwright, volontairement hors des dépendances du projet (PLAYWRIGHT=/chemin/ si installé ailleurs).
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { stillStage } from "../src/hero/frame.js";

const { chromium } = createRequire(process.env.PLAYWRIGHT || "/")("playwright");
const base = process.env.BASE || "http://127.0.0.1:5173";
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

for (const phone of [false, true]) {
  const format = phone ? "phone" : "wide";
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
  await page.goto(`${base}/?gl=force&t=0`);
  await page.waitForFunction(() => window.__stage?.ready(), null, { timeout: 60000 });
  for (const palette of ["sapin", "vermillon", "platine"]) {
    const url = await page.evaluate(
      async ([box, name]) => {
        document.documentElement.dataset.palette = name;
        await new Promise((r) => setTimeout(r, 60));
        return window.__stage.still(box);
      },
      [{ ...stillStage(phone), quality: 0.88 }, palette],
    );
    const data = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(new URL(`../src/hero/still/${palette}-${format}.webp`, import.meta.url), data);
    console.log(palette, format, `${(data.length / 1024).toFixed(0)} Ko`);
  }
  await page.close();
}
await browser.close();
