import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the built site works under any GitHub Pages sub-path (/<repo>/).
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
  },
  optimizeDeps: {
    include: ['exceljs', 'pptxgenjs', 'jszip'],
  },
  test: {
    environment: 'node',
    testTimeout: 120_000,
  },
});
