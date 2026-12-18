import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In development the browser talks only to this dev server, which forwards /api to Django. Same origin means
// no CORS and a refresh cookie that works with SameSite=Lax. (Production: Nginx does the same job.)
const apiTarget = process.env.VITE_API_PROXY || "http://localhost:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    // changeOrigin stays false on purpose: Django compares the Origin header with the Host header for CSRF.
    proxy: { "/api": { target: apiTarget, changeOrigin: false } },
  },
  test: { environment: "jsdom", globals: true, setupFiles: "./src/test/setup.js", css: false },
});
