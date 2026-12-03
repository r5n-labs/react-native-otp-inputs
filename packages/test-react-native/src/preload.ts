/**
 * Preload of `bun test` for a React Native package: list it first in the package's `bunfig.toml`.
 *
 *   [test]
 *   preload = ["@r5n/test-react-native/preload"]
 *
 * It sets the globals React Native's runtime provides, registers the `react-native` test double
 * (`./react-native.ts`) and gives every test a fresh native state. Anything specific to one package
 * (such as aliasing a workspace dependency to its sources) belongs in that package's own preload,
 * listed after this one.
 */

import { afterEach, beforeEach, jest, mock } from 'bun:test';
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
