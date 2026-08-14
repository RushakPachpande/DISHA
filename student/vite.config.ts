import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import http from 'node:http';
import path from 'path';
import { fileURLToPath } from 'url';

const apiProxy = {
  target: 'http://127.0.0.1:3000',
  changeOrigin: true,
  agent: new http.Agent({ keepAlive: false }),
};

export default defineConfig({
  plugins: [react(), tailwindcss(), basicSsl()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url)), './src'),
    },
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    hmr: { protocol: 'wss', clientPort: 5173 },
    proxy: {
      '/api': apiProxy,
      '/uploads': apiProxy,
    },
  },
});
