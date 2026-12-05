# @r5n/otp-core

## 0.2.0 (2026-12-05)

### 🪨 Features

- [`88ecc3d`](https://github.com/r5n-labs/react-native-otp-inputs/commit/88ecc3d) feat: v8

## 0.1.0 (2026-12-03)

### 🪨 First release: one-time code input logic with no dependencies and no framework.

<details>
<summary>Description</summary>

  - Pure functions: `resolveOptions`, `sanitize`, `extractCode` (finds the code in SMS or clipboard text such as "Your code is 123-456."), `applyInput`, `isComplete` and `getSlots`. Text that holds no code never becomes a complete value.
  - `createOtpController`: a small store built from closures. It fires `onChange` exactly once per visible change and `onComplete` for each new complete code. In controlled mode, `onComplete` waits for the next `update({ value })`: it fires with the code if the parent accepts it, once with the parent's own complete value if the parent normalises it (upper-casing, stripping spaces), and not at all if the parent reverts or reports an incomplete value. `setValue` accepts an empty string, a whole code (also inside a longer text) or a partial code, and ignores anything else. Snapshots are safe to use with `useSyncExternalStore`.
  - `@r5n/otp-core/dom`: `attachOtpInput(input, controller)` binds any `<input>` with one-time-code autofill hints, paste handling, IME composition, caret mirroring and form reset. It keeps text typed before it attaches, such as before hydration, and is safe to import during server-side rendering.
  - ESM and CommonJS builds with type declarations, and `sideEffects: false`. The published JavaScript is ES2021 (it uses logical assignment operators), so a bundler or runtime that targets older syntax must transpile it.
</details>
