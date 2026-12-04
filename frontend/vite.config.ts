import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import wails from "@wailsio/runtime/plugins/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
    // 本地验证独立看板时复用正在运行的只读网关；生产仍走同源 /api/board。
    proxy: process.env.BOARD_API_ORIGIN
      ? { "/api/board": { target: process.env.BOARD_API_ORIGIN, changeOrigin: true } }
      : undefined,
  },
  plugins: [tailwindcss(), react({ include: /\.(jsx|tsx)$/ }), wails("./bindings")],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // 不设 manualChunks：手动分组会连带吞掉 tslib 等共享依赖，或把仅懒加载页用的库并进首屏 vendor，
    // echarts / codemirror / highlight.js 会被拉回冷启动关键路径（用 scripts/startup-critical.mjs 核对）。
    chunkSizeWarningLimit: 600,
  },
});
