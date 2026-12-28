import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "path";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(__dirname, "../extension/call"),
    emptyOutDir: true,
    copyPublicDir: false,
    rollupOptions: {
      input: {
        "ext-call": resolve(__dirname, "ext-call.html"),
      },
    },
  },
});

