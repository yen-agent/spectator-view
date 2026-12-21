import { defineConfig, type Plugin } from "vite";
import { existsSync } from "node:fs";

// The hosted site's cover uses contributed footage. Source-only builds
// without a cover or a public origin must not announce the hosted URL.
function shareCard(): Plugin {
  let origin = "";
  return {
    name: "share-card",
    apply: "build",
    configResolved({ env }) {
      if (env.VITE_SITE_URL && existsSync("public/share.jpg"))
        origin = new URL(env.VITE_SITE_URL).origin;
    },
    transformIndexHtml(_html, { path }) {
      if (!origin || path !== "/index.html") return;
      return [
        { tag: "link", attrs: { rel: "canonical", href: origin + "/" } },
        { tag: "meta", attrs: { property: "og:url", content: origin + "/" } },
        {
          tag: "meta",
          attrs: { property: "og:image", content: origin + "/share.jpg" },
        },
        {
          tag: "meta",
          attrs: {
            property: "og:image:alt",
            content:
              "A skier wearing smart glasses with a trail map floating beside him.",
          },
        },
        {
          tag: "meta",
          attrs: { name: "twitter:card", content: "summary_large_image" },
        },
      ];
    },
  };
}

function debugEntry(): Plugin {
  const install = (server: {
    middlewares: {
      use: (fn: (req: any, res: any, next: () => void) => void) => void;
    };
  }) => {
    server.middlewares.use((req, _res, next) => {
      const u = new URL(req.url ?? "/", "http://localhost");
      if (u.pathname === "/debug/" || u.pathname === "/debug")
        req.url = "/debug/index.html" + u.search;
      next();
    });
  };
  return {
    name: "debug-entry",
    configureServer: install,
    configurePreviewServer: install,
  };
}
export default defineConfig({
  plugins: [debugEntry(), shareCard()],
  server: { host: true, port: 5190 },
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        studio: "index.html",
        demo: "demo.html",
        guide: "integration.html",
      },
    },
  },
});
