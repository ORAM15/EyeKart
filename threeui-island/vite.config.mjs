import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Isolated ThreeUI island for the EyeKart homepage hero.
// Builds a single self-contained IIFE bundle + one CSS file into
// assets/threeui/, which the homepage loads with plain <script> /
// <link> tags. No bundler or build step runs on Render.
export default defineConfig({
  plugins: [react()],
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
