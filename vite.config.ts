import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: new URL("./index.html", import.meta.url).pathname,
        mobile: new URL("./mobile.html", import.meta.url).pathname,
      },
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          charts: ["recharts"],
          leaflet: ["leaflet", "leaflet.markercluster"],
        },
      },
    },
  },
});
