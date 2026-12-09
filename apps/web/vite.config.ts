import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const serverOrigin = "http://127.0.0.1:43990";
  const frontendOrigins = new Set([
    "http://127.0.0.1:43991",
    "http://127.0.0.1:43992",
    "http://127.0.0.1:43993",
  ]);
  const proxy: ProxyOptions = {
    target: serverOrigin,
    changeOrigin: true,
    configure(proxyServer) {
      proxyServer.on("proxyReq", (proxyRequest, request) => {
        if (request.headers.origin && frontendOrigins.has(request.headers.origin))
          proxyRequest.setHeader("origin", serverOrigin);
      });
    },
  };

  return {
    plugins: [react(), tailwind()],
    define: {
      "import.meta.env.DEV_SERVER_ORIGIN": JSON.stringify(serverOrigin),
      "import.meta.env.FOXYTAIL_CHANNEL": JSON.stringify(mode === "msstore" ? "msstore" : "web"),
    },
    server: {
      host: "127.0.0.1",
      port: mode === "desktop" ? 43992 : 43991,
      strictPort: true,
      proxy: {
        "/api/": proxy,
        "/auth/": proxy,
        "/oauth/": proxy,
        "/.well-known/": proxy,
        "/health/": proxy,
      },
    },
    resolve: { dedupe: ["react", "react-dom"] },
    preview: { host: "127.0.0.1", port: 43993, strictPort: true },
    build: { target: "es2023", sourcemap: true },
  };
});
