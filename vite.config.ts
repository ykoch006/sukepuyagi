import { defineConfig } from "vite";

// in development the café server runs separately (npm run server); vite passes
// the websocket through so the client always connects to its own origin
export default defineConfig({
  server: {
    proxy: {
      "/ws": { target: "ws://localhost:8787", ws: true },
    },
  },
});
