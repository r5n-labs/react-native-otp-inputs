# @r5n/otp-react

One-time code input for React DOM. One real `<input>` sits invisibly over the visual slots, so the
browser keeps typing, deletion, selection, the context menu, paste and SMS autofill
(`autocomplete="one-time-code"`). The component only draws the value. It ships no CSS: you style
data attributes. Behaviour comes from
[`@r5n/otp-core`](https://www.npmjs.com/package/@r5n/otp-core).

- Digits only by default; letters, alphanumeric codes or your own `RegExp` on request.
- "Your code is 123-456" pasted or autofilled becomes `123456`.
- `onComplete` once per completed code; `autoSubmit` submits the form, once.
- One accessible text field, named by your `<label>`; slots hidden from assistive technology; an
  `errorMessage` announced as an alert.
- React 19 and later, StrictMode, server rendering and hydration (also under a strict Content
  Security Policy), Next.js App Router (`'use client'` is kept in the build).

<p align="center">
  <img src="https://raw.githubusercontent.com/r5n-labs/react-native-otp-inputs/develop/docs/assets/react-web.gif" alt="Six slots in two groups of three fill one by one in a browser, then Verified appears" width="60%" />
</p>

<p align="center"><sub>Chromium. The component and the stylesheet are in the <a href="https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/examples.md#verify-an-email">examples</a>.</sub></p>

## Install

```sh
npm install @r5n/otp-react
```

The only peer dependency is `react` 19 or later.

## Usage

```tsx
import { OtpInput } from '@r5n/otp-react';

export function VerifyForm() {
  return (
    <form method="post" action="/verify">
      <label htmlFor="code">Verification code</label>
      <OtpInput
        id="code"
        length={6}
        groups={[3, 3]}
        renderSeparator={() => '-'}
        name="code"
        autoSubmit
      />
      <button type="submit">Verify</button>
    </form>
  );
}
```

`autoSubmit` submits the form when the code is complete (Enter does not submit it a second time).
If you verify in JavaScript instead, use `onComplete` without `autoSubmit`, and allow one request
at a time: a corrected code completes again.

```css
[data-otp-root] {
  display: flex;
  gap: 0.5rem;
}
[data-otp-slot] {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 3.25rem;
  border: 1px solid #8e8e93;
  border-radius: 0.5rem;
  font:
    600 1.5rem / 1 ui-monospace,
    monospace;
}
[data-otp-slot][data-active] {
  outline: 2px solid #2563eb;
  outline-offset: -1px;
}
[data-otp-root][data-error] [data-otp-slot] {
  border-color: #dc2626;
}
[data-otp-input]::selection {
  background: transparent;
}
[data-otp-input]:autofill {
  -webkit-text-fill-color: transparent;
  transition: background-color 9999s;
}
@media (forced-colors: active) {
  [data-otp-slot][data-active] {
    outline-color: Highlight;
  }
}
```

The active slot is marked with an `outline`, which forced-colours mode (Windows High Contrast)
keeps. For a blinking fake caret, add a `@media (prefers-reduced-motion: reduce)` rule that stops
the animation; see
[a fake caret](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react/styling.md#a-fake-caret).

Controlled with an error and reset:

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useState } from 'react';

export function ControlledCode({ verify }: { verify: (code: string) => Promise<boolean> }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  return (
    <OtpInput
      length={6}
      value={code}
      error={error}
      errorMessage="That code is not right. Try again."
      onChange={(next) => {
        setCode(next);
        if (next !== '') setError(false);
      }}
      onComplete={async (complete) => {
        if (await verify(complete)) return;
        setError(true);
        setCode('');
      }}
    />
  );
}
```

Set `value` synchronously in `onChange`, as here. When the user completes the code, `onComplete`
fires once your state has accepted it: with the same value, or with your normalised value (for
example upper-cased). It does not fire if your state keeps its previous value. A value you set by
yourself fires no callbacks.
For asynchronous state (timers, transitions, stores), use an uncontrolled input with
`ref.setValue()`. `error` sets `aria-invalid` on the input and `data-error` on the root;
`errorMessage` is shown in a `role="alert"` element after the root while `error` is set.

## Props

| Prop                                                      | Default                           | Purpose                                                                                                                    |
| --------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `length`                                                  | required                          | Number of characters, 1 to 32.                                                                                             |
| `charset`                                                 | `'numeric'`                       | `'alphanumeric'`, `'alphabetic'`, `'any'` or a one-character `RegExp`.                                                     |
| `casing`                                                  | `'preserve'`                      | `'upper'` or `'lower'`.                                                                                                    |
| `groups`                                                  | `[length]`                        | Visual groups such as `[3, 3]`, with `renderSeparator`.                                                                    |
| `value`, `defaultValue`, `onChange`, `onComplete`         |                                   | Value and callbacks.                                                                                                       |
| `name`, `form`, `required`, `autoSubmit`                  |                                   | Form integration; `autoSubmit` calls `requestSubmit()` after `onComplete` (a temporary submit button in Safari before 16). |
| `autoComplete`, `inputMode`                               | `'one-time-code'`, from `charset` | Autofill token and virtual keyboard.                                                                                       |
| `direction`                                               | `'ltr'`                           | `'rtl'`, or `'auto'` to follow the page.                                                                                   |
| `mask`, `placeholder`, `error`, `errorMessage`            |                                   | Display states. `mask` is visual only; `type="password"` also protects it from screen readers.                             |
| `type`                                                    | `'text'`                          | `'password'` hides the value from screen readers too, but browsers then treat the code as a password.                      |
| `aria-label`, `aria-labelledby`, `aria-describedby`, `id` | "One-time code, 6 digits"         | Accessible name and description. A `<label>` replaces the default name.                                                    |
| `disabled`, `readOnly`, `autoFocus`, `onFocus`, `onBlur`  |                                   | As for any input.                                                                                                          |
| `className`, `style`, `slotClassName`                     |                                   | Root and slot classes.                                                                                                     |
| `render`, `renderSeparator`, `renderCaret`                |                                   | Custom slot content, separators and a fake caret.                                                                          |
| `passwordManagers`                                        | `'allow'`                         | `'ignore'` asks 1Password, LastPass, Bitwarden and Dashlane to skip the field.                                             |
| `inputProps`                                              |                                   | Extra attributes for the `<input>`, except those the component owns.                                                       |

Ref: `focus()`, `blur()`, `clear()`, `setValue(text)` (fires the callbacks; accepts an SMS body and
ignores text without a code), `getValue()`, `select()`, and `input`, the native element. Headless:
`useOtp(options)` returns `rootProps`, `inputProps`, `slots`, `snapshot`, `inputRef` and
`controller`.

## Documentation

- [Getting started](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react/getting-started.md)
- [API reference](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react/api.md)
- [Styling](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react/styling.md):
  data attributes, plain CSS, Tailwind, a fake caret
- [Forms](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react/forms.md):
  native forms, react-hook-form, Formik, server actions
- [Server rendering and frameworks](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/react/ssr-and-frameworks.md)
- [All documentation](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/README.md)

For React Native, use
[`react-native-otp-inputs`](https://www.npmjs.com/package/react-native-otp-inputs).

## Licence

[MIT](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/packages/otp-react/LICENSE)
