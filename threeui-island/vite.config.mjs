import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Isolated ThreeUI island for the EyeKart homepage hero.
// Builds a single self-contained IIFE bundle + one CSS file into
// assets/threeui/, which the homepage loads with plain <script> /
// <link> tags. No bundler or build step runs on Render.
export default defineConfig({
  plugins: [react()],
  // Browsers have no Node `process` global. The ThreeUI/React code in the
  // bundle reads `process.env.NODE_ENV` at load time, and without this
  // replacement the whole IIFE throws `ReferenceError: process is not
  // defined` before the island mounts (found 2026-11-30: no canvas, no
  // arcs). Replacing it at build time removes every `process` reference.
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: '../assets/threeui',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: 'src/main.tsx',
      name: 'EyeKartThreeUIHero',
      formats: ['iife'],
      fileName: () => 'threeui-hero.js',
    },
    rollupOptions: {
      output: {
        assetFileNames: 'threeui-hero.[ext]',
      },
    },
  },
});
