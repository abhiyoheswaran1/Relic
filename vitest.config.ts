import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(`./packages/${p}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      'node:sqlite': fileURLToPath(new URL('./test/shims/node-sqlite.mjs', import.meta.url)),
      '@relic/core': src('core'),
      '@relic/domain': src('domain'),
      '@relic/events': src('events'),
      '@relic/evidence-store': src('evidence-store'),
      '@relic/policy': src('policy'),
      '@relic/storage': src('storage'),
      '@relic/browser-runtime': src('browser-runtime'),
      '@relic/behaviour-graph': src('behaviour-graph'),
      '@relic/experiment-engine': src('experiment-engine'),
      '@relic/artifact-generator': src('artifact-generator'),
      '@relic/ghost-api': src('ghost-api'),
      '@relic/exploration': src('exploration'),
      '@relic/api-adapter': src('api-adapter'),
    },
  },
  // node:sqlite is a recent Node builtin that Vite's resolver does not yet know;
  // keep it external so Node loads it directly.
  ssr: {
    external: ['node:sqlite', 'playwright'],
  },
  test: {
    server: {
      deps: {
        external: ['node:sqlite', 'playwright'],
      },
    },
    globals: false,
    environment: 'node',
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts'],
    },
  },
});
