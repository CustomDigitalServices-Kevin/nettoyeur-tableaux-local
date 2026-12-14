import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { copyFileSync } from "node:fs";

export default defineConfig({
  base: "./",
  esbuild: { charset: "ascii" },
  plugins: [
    react(),
    {
      name: "bundle-notices",
      apply: "build",
      writeBundle() {
        copyFileSync("THIRD-PARTY-LICENSES.txt", "dist/THIRD-PARTY-LICENSES.txt");
      },
    },
  ],
  build: { target: "es2022", modulePreload: false },
});
