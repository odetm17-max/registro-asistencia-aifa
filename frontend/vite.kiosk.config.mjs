import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const certPath = new URL('./certs/aifa-local.crt', import.meta.url);
const keyPath = new URL('./certs/aifa-local.key', import.meta.url);
const https =
  existsSync(certPath) && existsSync(keyPath)
    ? { cert: readFileSync(certPath), key: readFileSync(keyPath) }
    : undefined;

const rewriteRoot = (server) => {
  server.middlewares.use((req, _res, next) => {
    const url = req.url ?? '';
    if (url === '/' || url.startsWith('/?')) {
      const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
      req.url = `/kiosk.html${query}`;
    }
    next();
  });
};

const kioskEntry = {
  name: 'kiosk-entry',
  configureServer: rewriteRoot,
  configurePreviewServer: rewriteRoot,
  closeBundle() {
    const built = fileURLToPath(
      new URL('../dist-kiosk/kiosk.html', import.meta.url),
    );
    const root = fileURLToPath(
      new URL('../dist-kiosk/index.html', import.meta.url),
    );
    if (existsSync(built)) copyFileSync(built, root);
  },
};

export default defineConfig({
  plugins: [react(), kioskEntry],
  base: './',
  build: {
    outDir: '../dist-kiosk',
    rollupOptions: {
      input: fileURLToPath(new URL('./kiosk.html', import.meta.url)),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
    ...(https ? { https } : {}),
  },
  preview: {
    host: '0.0.0.0',
    port: 4174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
    ...(https ? { https } : {}),
  },
});
