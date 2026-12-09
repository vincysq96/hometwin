/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiTarget = process.env['API_PROXY_TARGET'] ?? 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // Same-origin in dev too: the browser talks to Vite, Vite forwards /api to the API.
    proxy: { '/api': { target: apiTarget, changeOrigin: false, xfwd: true } },
    // Docker Desktop (Windows/macOS) does not forward file events into bind mounts.
    watch: process.env['VITE_USE_POLLING'] ? { usePolling: true, interval: 300 } : null,
  },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: true,
    rolldownOptions: {
      output: {
        // Stable chunks for the 3D stack, each measured by its own budget (package.json).
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]\.pnpm[\\/]three@/ },
            {
              name: 'react-three-fiber',
              test: /node_modules[\\/]\.pnpm[\\/](@react-three|three-stdlib|three-mesh-bvh|troika|camera-controls|maath|meshline|stats)/,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/main.tsx',
        'src/test-setup.ts',
        // WebGL render-only components: exercised by the Playwright e2e suite, not jsdom.
        'src/features/viewer/HomeViewer.tsx',
        'src/features/viewer/ThumbnailPage.tsx',
        'src/features/viewer/SyntheticPage.tsx',
        'src/features/editor/Scene3D.tsx',
        'src/features/viewer/StyledViewer.tsx',
        'src/features/viewer/SurfaceMeshes.tsx',
        'src/features/viewer/FurnitureModel.tsx',
        // M7 dollhouse stage and structure meshes: render-only too (their builders are unit tested).
        'src/features/viewer/ModernStage.tsx',
        'src/features/viewer/StructureMeshes.tsx',
      ],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
