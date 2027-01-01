import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { fileParallelism: false, include: ['test/**/*.test.ts'], testTimeout: 200_000, hookTimeout: 90_000 },
  resolve: { alias: { 'cloudflare:sockets': new URL('./test/sockets-stub.ts', import.meta.url).pathname, 'cloudflare:workers': new URL('./test/cloudflare-stub.ts', import.meta.url).pathname } },
});
