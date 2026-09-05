import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import mkcert from 'vite-plugin-mkcert';
import http from 'node:http';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));

const apiProxy = {
  target: 'http://127.0.0.1:3001',
  changeOrigin: true,
  // Avoid sticky keep-alive sockets hanging Vite's proxy on Windows.
  agent: new http.Agent({ keepAlive: false }),
  timeout: 20_000,
  proxyTimeout: 20_000,
};

export default defineConfig(({ command }) => ({
  plugins: [...react(), ...tailwindcss(), ...(command === 'serve' ? [mkcert()] : [])],
  resolve: {
    alias: {
      '@': path.resolve(root, './src'),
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
      '/media': apiProxy,
      '/socket.io': { ...apiProxy, ws: true },
    },
  },
}));
