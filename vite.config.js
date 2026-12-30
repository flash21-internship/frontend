import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    // ARTEX Defense Playbook: never publish .map source maps in production bundles
    sourcemap: false,
  },
  server: { proxy: { "/api": "http://localhost:8000" } },
});
