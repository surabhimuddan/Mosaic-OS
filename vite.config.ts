import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// `BASE_PATH=/Mosaic-OS/ npm run build` produces a GitHub Pages build; the default suits Vercel or any root host.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  worker: { format: 'es' },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
  },
});
