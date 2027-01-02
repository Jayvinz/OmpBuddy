import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: ompbuddy-file:; connect-src 'self' ompbuddy-file:; font-src 'self' data:; frame-src 'self' http: https: blob: ompbuddy-file:;";

export default defineConfig(() => {
  // Variant is independent of Vite's mode so renderer semantics stay production for both outputs.
  const variant = process.env.OB_BUILD_VARIANT === "debug" ? "debug" : "prod";
  return {
    root: ".",
    base: "./",
    plugins: [
      react(),
      {
        name: "ompbuddy-csp",
        apply: "build",
        transformIndexHtml(html) {
          return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
        },
      },
    ],
    server: { port: 5273, strictPort: true },
    optimizeDeps: { entries: ["index.html", "screenshot-editor.html"] },
    build: {
      outDir: `out/${variant}/renderer`,
      emptyOutDir: true,
      target: "chrome138",
      sourcemap: variant === "debug",
      minify: variant === "debug" ? false : "esbuild",
      rollupOptions: {
        input: {
          main: "index.html",
          screenshotEditor: "screenshot-editor.html",
        },
      },
    },
  };
});
