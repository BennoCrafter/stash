import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
  plugins: [solid()],
  // API=http://minibob.local:8008 npm run dev tries the UI against another server
  server: { proxy: { "/api": process.env.API || "http://localhost:8005" } },
});
