import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: process.env.DEV_API_PROXY_TARGET || "https://fermil-srl-backend.vercel.app",
        changeOrigin: true,
        rewrite: (path) => path,
      },
    },
  },
});
