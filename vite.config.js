import { defineConfig } from 'vitest/config';

const allowedHosts = ['.port.murmur-ports.com'];

export default defineConfig({
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
  server: { allowedHosts },
  preview: { allowedHosts },
  test: { include: ['test/**/*.test.js'] },
});
