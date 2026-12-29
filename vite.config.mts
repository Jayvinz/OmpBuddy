import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:";

export default defineConfig({
  root: ".",
  base: "./",
  plugins: [
    react(),
    {
      name: "pibuddy-csp",
      apply: "build",
      transformIndexHtml(html) {
        return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
      },
    },
  ],
  server: { port: 5273, strictPort: true },
  optimizeDeps: { entries: ["index.html"] },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "chrome138",
  },
});
