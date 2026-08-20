import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import mkcert from 'vite-plugin-mkcert';
import http from 'node:http';
import os from 'node:os';
import path from 'path';
import { fileURLToPath } from 'url';

function apiProxyTarget() {
  const addrs = Object.values(os.networkInterfaces())
    .flat()
    .filter((addr): addr is os.NetworkInterfaceInfo => Boolean(addr && !addr.internal && addr.family === 'IPv4'))
    .map((addr) => addr.address);
  const host =
    addrs.find((ip) => ip.startsWith('192.168.') || ip.startsWith('10.') || ip.startsWith('172.16.')) ??
    addrs[0] ??
    '127.0.0.1';
  return `http://${host}:3001`;
}

const apiProxy = {
  target: apiProxyTarget(),
  changeOrigin: true,
  agent: new http.Agent({ keepAlive: false }),
};

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), ...(command === 'serve' ? [mkcert()] : [])],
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
      '/media': apiProxy,
    },
  },
}));
