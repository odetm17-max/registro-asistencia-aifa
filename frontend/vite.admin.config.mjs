import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const certPath = new URL('./certs/aifa-local.crt', import.meta.url);
const keyPath = new URL('./certs/aifa-local.key', import.meta.url);
const https =
  existsSync(certPath) && existsSync(keyPath)
    ? { cert: readFileSync(certPath), key: readFileSync(keyPath) }
    : undefined;

export default defineConfig({
  plugins: [react()],
  base: './',
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'lucide-react',
    ],
  },
  build: { outDir: '../dist-admin' },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/face-api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.slice('/face-api'.length) || '/',
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
    ...(https ? { https } : {}),
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    proxy: {
      '/face-api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.slice('/face-api'.length) || '/',
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
    ...(https ? { https } : {}),
  },
});
