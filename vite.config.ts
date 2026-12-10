import { defineConfig } from "vite";

// in development the café server runs separately (npm run server); vite passes
// the websocket through so the client always connects to its own origin
// CAFE_SERVER points at a café server on another port (default 8787)
const server = process.env.CAFE_SERVER ?? "localhost:8787";

export default defineConfig({
  server: {
    proxy: {
      "/ws": { target: `ws://${server}`, ws: true },
      // signing in with discord goes through the café server too
      "/auth": { target: `http://${server}` },
    },
  },
});
