import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;
const mock = process.env.VITE_PAUTA_MOCK === "1";

const mockAlias = {
  "@tauri-apps/api/core": new URL("./src/mock/tauriCore.ts", import.meta.url)
    .pathname,
  "@tauri-apps/api/event": new URL("./src/mock/tauriEvent.ts", import.meta.url)
    .pathname,
  "@tauri-apps/plugin-dialog": new URL(
    "./src/mock/pluginDialog.ts",
    import.meta.url,
  ).pathname,
  "@tauri-apps/plugin-opener": new URL(
    "./src/mock/pluginOpener.ts",
    import.meta.url,
  ).pathname,
};

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],

  resolve: mock ? { alias: mockAlias } : {},

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    open: mock,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
