/**
 * Preload of `bun test` (`bunfig.toml`): the globals React Native's runtime provides, the
 * `react-native` test double and a fresh native state before every test.
 */

import { afterEach, beforeEach, jest, mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { resetNative } from './native';
import * as ReactNativeDouble from './react-native';

// Globals of React Native's Jest setup (`@react-native/jest-preset`): the development flag, the
// React `act` environment flag, and animation frames on top of timers, so fake timers drive them.
Object.defineProperties(globalThis, {
  __DEV__: { configurable: true, enumerable: true, writable: true, value: true },
  IS_REACT_ACT_ENVIRONMENT: { configurable: true, enumerable: true, writable: true, value: true },
  requestAnimationFrame: {
    configurable: true,
    enumerable: true,
    writable: true,
    value: (callback: (time: number) => void): ReturnType<typeof setTimeout> =>
      setTimeout(() => callback(performance.now()), 0),
  },
  cancelAnimationFrame: {
    configurable: true,
    enumerable: true,
    writable: true,
    value: (id: ReturnType<typeof setTimeout>): void => clearTimeout(id),
  },
});

mock.module('react-native', () => ReactNativeDouble);

// Inside the monorepo the tests run against core's sources, so a stale `packages/otp-core/dist`
// is never tested silently (C:S4-7). Outside it (the compatibility fixtures) core is installed from
// its tarball and resolved normally.
const coreSource = join(import.meta.dir, '../../otp-core/src/index.ts');
if (existsSync(coreSource)) mock.module('@r5n/otp-core', () => import(coreSource));

// Before every test, as Jest's `restoreMocks` and `clearMocks` did: spies of the last test are
// restored, and the double starts again from the iOS light defaults.
beforeEach(() => {
  mock.restore();
  resetNative();
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = true;
});

// A test that fails between `useFakeTimers` and `useRealTimers` must not leave fake timers behind.
afterEach(() => {
  jest.useRealTimers();
});
