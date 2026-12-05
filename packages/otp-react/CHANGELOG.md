# @r5n/otp-react

## 0.2.0 (2026-12-05)

### 🪨 Features

- [`88ecc3d`](https://github.com/r5n-labs/react-native-otp-inputs/commit/88ecc3d) feat: v8

### Dependency updates
- `@r5n/otp-core` 0.1.0 → 0.2.0

## 0.1.0 (2026-12-03)

### 🪨 First release: a headless one-time code input for React DOM (React 19 or newer), built on `@r5n/otp-core`.

<details>
<summary>Description</summary>

  - `OtpInput` renders one real `<input>` over any number of visual slots, so browser autofill (`autocomplete="one-time-code"`), paste, selection and screen readers work as they do on a single field. `ref.input` gives the native element.
  - `useOtp` hook and a `render` prop for custom slots. Slots expose their state through `data-*` attributes, and the only built-in styles are those needed for the input overlay.
  - Controlled or uncontrolled value with `onChange` and `onComplete`. In controlled mode, `onComplete` (and `autoSubmit`) waits for the parent's next `value`: it fires with the code if the parent accepts it, once with the parent's own complete value if the parent normalises it in `onChange` (upper-casing, stripping spaces), and not at all if the parent reverts or reports an incomplete value.
  - `direction` (`'ltr'` by default, `'rtl'` or `'auto'` to follow the page) and `errorMessage`, an alert linked to the input while `error` is set.
  - `mask` hides the characters on screen only; the input stays `type="text"`, so password managers leave it alone. `type="password"` is an opt-in that hides them from assistive technology too.
  - Form integration through `name`, `autoSubmit` and `form.reset()`. Server-side rendering without hydration mismatches keeps text typed before hydration, and works under a strict style CSP. Safe under React StrictMode.
  - ESM and CommonJS builds with type declarations, marked `"use client"`. The published JavaScript is ES2021.
</details>

### Dependency updates
- `@r5n/otp-core` 0.0.0 → 0.1.0
