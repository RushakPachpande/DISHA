import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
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

const apiOrigin = apiProxyTarget();

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url)), './src'),
    },
  },
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    hmr: { clientPort: 5174 },
    proxy: {
      '/api': { target: apiOrigin, changeOrigin: true },
      '/media': { target: apiOrigin, changeOrigin: true },
    },
  },
});
