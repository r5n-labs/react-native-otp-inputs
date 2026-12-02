import { defineConfig, type ViteUserConfig } from 'vitest/config';

// Tests that need a DOM opt into happy-dom per file with a `@vitest-environment happy-dom` docblock.
const config: ViteUserConfig = defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test-d.ts'],
      thresholds: { lines: 95, branches: 95, functions: 95, statements: 95 },
    },
  },
});

export default config;
