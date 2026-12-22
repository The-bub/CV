// Dessine les images fixes (premier affichage et repli sans WebGL) à partir des scènes elles-mêmes.
//   npm run dev   puis   node prototypes/tools/stills.mjs [a b c]      (playwright, hors dépendances du projet)
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { stillStage } from "../shared/frames.js";

const { chromium } = createRequire(process.env.PLAYWRIGHT || "/")("playwright");
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ["a", "b", "c"];
const base = process.env.BASE || "http://127.0.0.1:5173";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });

await Promise.all(
  ids.map(async (id) => {
    const dir = new URL(`../${id}/still/`, import.meta.url);
    mkdirSync(dir, { recursive: true });
    for (const phone of [false, true]) {
      const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
      await page.goto(`${base}/prototypes/${id}.html?gl=force&t=0`);
      await page.waitForFunction(() => window.__stage?.ready(), null, { timeout: 60000 });
      for (const palette of ["sapin", "vermillon", "platine"]) {
        const url = await page.evaluate(
          async ([box, name]) => {
            document.documentElement.dataset.palette = name;
            await new Promise((r) => setTimeout(r, 60));
            return window.__stage.still(box);
          },
          [{ ...stillStage(id, phone), quality: 0.88 }, palette],
        );
        const data = Buffer.from(url.split(",")[1], "base64");
        writeFileSync(new URL(`${palette}-${phone ? "phone" : "wide"}.webp`, dir), data);
        console.log(id, palette, phone ? "phone" : "wide", `${(data.length / 1024).toFixed(0)} Ko`);
      }
      await page.close();
    }
  }),
);
await browser.close();
