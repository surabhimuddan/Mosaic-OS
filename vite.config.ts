import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import vercel from './vercel.json' with { type: 'json' };

// same headers in preview as on vercel, so the e2e tests run with the csp
const headers = Object.fromEntries(
  vercel.headers
    .filter((h) => h.source === '/(.*)')
    .flatMap((h) => h.headers.map((x) => [x.key, x.value])),
);

// BASE_PATH=/Mosaic-OS/ for github pages
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  worker: { format: 'es' },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1', headers },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 700,
    license: { fileName: 'third-party-licenses.md' },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
  },
});
