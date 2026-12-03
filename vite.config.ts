import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const API_PORT = Number(process.env.API_PORT ?? 8787);

export default defineConfig({
  root: 'src/client',
  publicDir: '../../public',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    // TV WebViews on Google TV are modern Chromium, but stay conservative.
    target: 'chrome100',
    // The stylesheet is also read by iPhone Safari, which still needs prefixes
    // (-webkit-user-select) that a Chrome-only target strips.
    cssTarget: ['chrome100', 'safari16'],
  },
  server: {
    host: true,
    proxy: {
      '/api': `http://localhost:${API_PORT}`,
    },
  },
});
