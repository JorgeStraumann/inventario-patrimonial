import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // React + Supabase pesan ~140 KB comprimidos; jsQR se carga aparte, solo con la cámara.
  build: { chunkSizeWarningLimit: 600 },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
