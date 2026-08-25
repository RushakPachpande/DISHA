import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import mkcert from 'vite-plugin-mkcert';
import http from 'node:http';
import os from 'node:os';
import path from 'path';
import { fileURLToPath } from 'url';

function privateIPv4s(): string[] {
  const out: string[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.internal || addr.family !== 'IPv4') continue;
      const parts = addr.address.split('.').map(Number);
      const [a, b] = parts;
      const isPrivate =
        a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
      if (isPrivate) out.push(addr.address);
    }
  }
  return out;
}

function isInductionApi(host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get({ host, port: 3001, path: '/health', timeout: 500 }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk as Buffer));
      res.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString()) as { service?: string };
          resolve(body.service === 'induction-api');
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function apiProxyTarget() {
  const hosts = [...privateIPv4s(), '127.0.0.1'];
  for (const host of hosts) {
    if (await isInductionApi(host)) return `http://${host}:3001`;
  }
  return `http://${privateIPv4s()[0] ?? '127.0.0.1'}:3001`;
}

export default defineConfig(async ({ command }) => {
  const apiProxy = {
    target: await apiProxyTarget(),
    changeOrigin: true,
    agent: new http.Agent({ keepAlive: false }),
  };
  return {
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
  };
});
