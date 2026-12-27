import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { chunkSizeWarningLimit: 1000 }, // 대부분 Three.js라 더 나눌 것이 없다
});
