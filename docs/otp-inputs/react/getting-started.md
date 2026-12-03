# Getting started with React (web)

`@r5n/otp-react` renders a row of slots with one real `<input>` stacked invisibly on top of them.
The browser keeps typing, deletion, selection, the context menu, paste and SMS autofill
(`autocomplete="one-time-code"`); the component draws the value in the slots. It ships no CSS: you
style data attributes. Behaviour comes from [`@r5n/otp-core`](../core/overview.md).

## Requirements

| Requirement | Version                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `react`     | 19 or later, the only peer dependency (render with `react-dom`, as any web React app does)       |
| Browsers    | current Chrome, Edge, Firefox and Safari, including iOS Safari and Android Chrome                |
| Frameworks  | any React DOM setup: Vite, Next.js (App and Pages Router), Remix and React Router, Astro islands |

The package's tests run on React 19.3 in a simulated DOM (happy-dom); see
[SSR and frameworks](ssr-and-frameworks.md#react-versions) for what is checked on the React 19.0 floor.

## Install

```sh
npm install @r5n/otp-react
```

With another package manager, use `pnpm add`, `yarn add` or `bun add` instead. `@r5n/otp-core` is
installed with it.

## A first form

```tsx
import { OtpInput } from '@r5n/otp-react';
import './otp.css';

export function VerifyForm() {
  return (
    <form method="post" action="/verify">
      <label htmlFor="code">Enter the code we sent you</label>
      <OtpInput id="code" length={6} name="code" autoSubmit autoFocus />
      <button type="submit">Verify</button>
    </form>
  );
}
```

The `<label htmlFor>` names the input; the component then leaves out its default `aria-label`.
`autoSubmit` submits the form as soon as the code is complete, through `requestSubmit()`, so
native validation and your `submit` handlers run, and Enter does not submit the same code twice.
The code is posted under `name`.

And a minimal stylesheet, since the component ships none:

```css
/* otp.css */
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
[data-otp-input]::selection {
  background: transparent;
}
@media (forced-colors: active) {
  [data-otp-slot][data-active] {
    outline-color: Highlight;
  }
}
```

[Styling](styling.md) covers every state, Tailwind, a blinking caret and the autofill background.

What you get without more code:

- digits only (`charset: 'numeric'`) and the numeric keypad (`inputmode="numeric"`);
- SMS code suggestions in iOS Safari and Chrome on Android (`autocomplete="one-time-code"`);
- "Your code is 123-456" pasted or autofilled as `123456`;
- one `onComplete` per completed code; a corrected code completes again;
- Backspace, Delete, arrow keys, select all and replacing a selection, as in any text field;
- one accessible text field, named by your `<label>` (or "One-time code, 6 digits" without one),
  with the slots hidden from assistive technology;
- slots laid out left to right, also on right-to-left pages (`direction` changes it);
- a `pattern` attribute, so `required` rejects an incomplete code.

## Controlled or uncontrolled

```tsx
import { OtpInput } from '@r5n/otp-react';
import { useState } from 'react';
import { verifyCode } from './api';

export function ControlledCode() {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);

  return (
    <OtpInput
      length={6}
      value={code}
      error={error}
      onChange={(next) => {
        setCode(next);
        setError(false);
      }}
      onComplete={async (complete) => {
        if (await verifyCode(complete)) return;
        setError(true);
        setCode('');
      }}
    />
  );
}
```

A value the parent sets by itself never fires `onChange` or `onComplete`, so clearing it after a
wrong code is silent and the input keeps focus. `error` sets `aria-invalid` on the input and
`data-error` on the root.

Set `value` synchronously inside `onChange`, as here. A user's edit is shown at once and answered
by the next render. When the user completes the code, `onComplete` fires once your state has
accepted it: with the same value, or with your normalised value (for example upper-cased). It does
not fire if your state keeps its previous value. If your state updates later (a timer, an `await`, a transition or an
asynchronous store), edits are reverted before your update arrives and `onComplete` does not fire:
use an uncontrolled input with `ref.setValue()` and `ref.clear()` instead. Details:
[controlled values](api.md#controlled-values).

## The ref

```tsx
import { OtpInput, type OtpInputRef } from '@r5n/otp-react';
import { useRef } from 'react';

export function CodeWithPasteButton() {
  const ref = useRef<OtpInputRef>(null);
  return (
    <>
      <OtpInput ref={ref} length={6} />
      <button
        type="button"
        onClick={async () => ref.current?.setValue(await navigator.clipboard.readText())}
      >
        Paste code
      </button>
    </>
  );
}
```

`setValue` takes any text, finds the code in it and fires `onChange` and `onComplete` like a user
edit. Text that holds no code ("Error: 15") is ignored, and `''` clears the field. The ref also has
`focus()`, `blur()`, `clear()`, `getValue()`, `select()` and `input` (the native element); see the
[API reference](api.md#ref-otpinputref).

## Next

- [API reference](api.md): every prop, the ref, `useOtp` and the types.
- [Styling](styling.md): data attributes, plain CSS, Tailwind, a fake caret.
- [Forms](forms.md): native forms, `autoSubmit`, react-hook-form, Formik, server actions.
- [SSR and frameworks](ssr-and-frameworks.md): Next.js, Remix, hydration, StrictMode.
- Not using React? The core has recipes for
  [vanilla JavaScript](../recipes/vanilla.md), [Vue](../recipes/vue.md),
  [Svelte](../recipes/svelte.md), [Solid](../recipes/solid.md), [Angular](../recipes/angular.md)
  and [Lit](../recipes/lit.md).
