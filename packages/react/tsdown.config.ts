import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs'],
  platform: 'neutral',
  target: 'es2020',
  dts: { generator: 'oxc' },
  clean: true,
  // The `'use client'` directive lives only in the entry module, and Rolldown emits a top-level
  // directive of an entry module at the top of its chunk (rolldown.rs/in-depth/directives), so
  // Next.js and other RSC bundlers see it in both `dist/index.js` and `dist/index.cjs`. The
  // generic warning about module-level directives does not apply.
  checks: { moduleLevelDirective: false },
});

export default config;
