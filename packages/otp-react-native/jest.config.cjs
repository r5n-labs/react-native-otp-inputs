const { existsSync } = require('node:fs');
const { join } = require('node:path');

// Inside the monorepo, test against core's sources rather than its build, so a stale
// `packages/otp-core/dist` is never tested silently (C:S4-7). Outside it (the compatibility fixtures),
// core is installed from its tarball and resolved normally.
const coreSource = join(__dirname, '../otp-core/src/index.ts');

/** @type {import('jest').Config} */
module.exports = {
  preset: '@react-native/jest-preset',
  testMatch: ['<rootDir>/src/**/__tests__/**/*.test.{ts,tsx}'],
  moduleNameMapper: existsSync(coreSource) ? { '^@r5n/otp-core$': coreSource } : {},
  clearMocks: true,
  restoreMocks: true,
  collectCoverageFrom: ['<rootDir>/src/**/*.{ts,tsx}', '!<rootDir>/src/**/__tests__/**'],
  coverageReporters: ['text', 'text-summary'],
  coverageThreshold: {
    global: { branches: 90, functions: 90, lines: 90, statements: 90 },
  },
};
