import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { buildQualification,compactQualificationEntry } from "./scripts/build-qualification.mjs";

// base: './' (đường dẫn tương đối) hoạt động tốt cho GitHub Pages dạng
// project page (https://<user>.github.io/<repo>/) mà KHÔNG cần biết tên repo.
// App này dùng điều hướng nội bộ (state), không dùng router theo URL nên
// base tương đối là an toàn. Nếu bạn deploy lên custom domain hoặc user page
// (https://<user>.github.io/) thì có thể đổi thành '/'.
let qualificationRoot;
export default defineConfig({
  plugins: [react(), {
    name: "qualification-browser-assets",
    async configResolved(config) {
      qualificationRoot=config.root;
      // SSR unit loaders do not serve the qualification browser entrypoint.
      if (config.command === "serve" && config.server.middlewareMode) return;
      await buildQualification(config.root, {...loadEnv(config.mode, config.root, ""), ...process.env});
    },
    async writeBundle(options){await compactQualificationEntry(qualificationRoot,options.dir);},
  }],
  base: "./",
  build: {
    outDir: "dist",
    manifest: true,
    target: "es2020",
    cssMinify: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Tách vendor để trình duyệt cache riêng (đổi code app không phải
        // tải lại react/supabase) + tải song song → nhanh hơn ở lần sau.
        manualChunks: {
          "vendor-react": ["react", "react-dom"],
          "vendor-supabase": ["@supabase/supabase-js"],
          "vendor-icons": ["lucide-react"],
        },
      },
    },
  },
});
