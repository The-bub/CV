import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Construction séparée des trois prototypes. Le site (vite.config.js à la racine) ne les connaît pas.
//   npx vite build -c prototypes/vite.config.js      ->  prototypes/dist
const root = fileURLToPath(new URL("..", import.meta.url));
const page = (n) => fileURLToPath(new URL(`./${n}.html`, import.meta.url));

export default defineConfig({
  root,
  base: "./",
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    emptyOutDir: true,
    copyPublicDir: false,
    chunkSizeWarningLimit: 700,
    assetsInlineLimit: 0,
    rollupOptions: { input: { a: page("a"), b: page("b"), c: page("c") } },
  },
});
