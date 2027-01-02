import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],

  server: {
    host: "localhost",
    port: 3000,
    strictPort: true,
  },

  build: {
    outDir: "dist",
    sourcemap: false,
  },

  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: "./src/setupTests.js",
    clearMocks: true,
  },
});