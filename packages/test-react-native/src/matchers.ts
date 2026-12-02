// Types of the matchers `@testing-library/react-native` adds to `expect` (`toBeOnTheScreen`,
// `toHaveTextContent`, ...), declared for Bun's `expect`. Types only: the matchers themselves are
// added to `expect` when the library loads (`./testing-library.ts`).
import type { JestNativeMatchers } from '@testing-library/react-native/dist/matchers/types';

declare module 'bun:test' {
  interface Matchers<T = unknown> extends JestNativeMatchers<void> {
    /** Never set: keeps `T` in use so this declaration can merge with Bun's `Matchers<T>`. */
    readonly __received?: T;
  }
}
