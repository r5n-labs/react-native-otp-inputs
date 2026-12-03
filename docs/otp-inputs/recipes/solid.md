# Solid

> Verified with Solid 2.0.4 (`solid-js`, `@solidjs/web`), `@solidjs/vite-plugin` 3.0.1, Vite 8.4.1,
> Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0 (packed from this branch at 92e7860)
> on 2026-12-03. Level: executed (12 tests render the components with `render` and `flush` and
> simulate typing, backspace, a rejected character, paste, autofill, a parent reset, a refused edit,
> option changes, disposal and the verify form, and assert that Solid's dev build reports no
> diagnostics); type-checked with `tsc` 7.0.2 (`jsx: preserve`). The Solid 1.9 variant below was
> executed too (Solid 1.9.20, `vite-plugin-solid` 2.11.17, 11 tests) and type-checked with
> `tsc` 7.0.2. Server-side rendering was not executed.

An `OtpInput` component that owns one [controller](../core/api.md#createotpcontroller), renders
its snapshot from a signal and binds the `<input>` with
[`attachOtpInput`](../core/dom-binder.md). The main recipe targets Solid 2; the
[Solid 1.9 variant](#solid-19) follows. Other frameworks: [recipes index](README.md).

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

## The component

`src/OtpInput.tsx`:

```tsx
import { createOtpController, type OtpCharset } from '@r5n/otp-core';
import { attachOtpInput } from '@r5n/otp-core/dom';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, For, omit, onSettled, untrack } from 'solid-js';

type InputAttributes = Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'name' | 'ref' | 'onChange'
>;

export interface OtpInputProps extends InputAttributes {
  /** Accessible name of the input, for example "Verification code". */
  label: string;
  length?: number;
  groups?: readonly number[];
  charset?: OtpCharset | RegExp;
  /** Form field name; read once, when the input is attached. */
  name?: string;
  /** Controlled value; leave it undefined for an uncontrolled field. */
  value?: string;
  onChange?: (value: string) => void;
  onComplete?: (code: string) => void;
}

export function OtpInput(props: OtpInputProps): JSX.Element {
  const rest = omit(
    props,
    'label',
    'length',
    'groups',
    'charset',
    'name',
    'value',
    'onChange',
    'onComplete',
  );
  // A deliberate one-time read: later prop changes reach the controller through the effect below.
  const controller = untrack(() =>
    createOtpController({
      length: props.length ?? 6,
      groups: props.groups,
      charset: props.charset,
      value: props.value,
      onChange: (value) => props.onChange?.(value),
      onComplete: (code) => props.onComplete?.(code),
    }),
  );
  const [snapshot, setSnapshot] = createSignal(controller.getSnapshot());
  let input: HTMLInputElement | undefined;

  // Runs once, in the browser, after the first render; the cleanup runs when the owner is disposed.
  onSettled(() => {
    if (input === undefined) return;
    const unsubscribe = controller.subscribe(() => setSnapshot(controller.getSnapshot()));
    const detach = attachOtpInput(input, controller, { name: props.name });
    setSnapshot(controller.getSnapshot());
    return () => {
      detach();
      unsubscribe();
      controller.destroy();
    };
  });

  // Compute tracks the props and the value on screen; apply reconciles them after render.
  // Tracking the value on screen reverts an edit when the parent keeps its `value`.
  createEffect(
    () => ({
      length: props.length ?? 6,
      groups: props.groups,
      charset: props.charset,
      value: props.value,
      shown: snapshot().value,
    }),
    ({ length, groups, charset, value }) => controller.update({ length, groups, charset, value }),
  );

  return (
    <div
      class="otp"
      data-complete={snapshot().isComplete || undefined}
      data-focused={snapshot().isFocused || undefined}
    >
      <input
        {...rest}
        ref={(element) => {
          input = element;
        }}
        aria-label={props.label}
      />
      <div class="otp-cells" aria-hidden="true">
        <For each={snapshot().slots}>
          {(slot) => (
            <div
              data-filled={slot.isFilled || undefined}
              data-active={slot.isActive || undefined}
              data-group-end={slot.isLastInGroup || undefined}
            >
              {slot.char}
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
```

- The controller is created once. `untrack` marks the initial prop reads as a deliberate one-time
  snapshot (Solid 2 reports `STRICT_READ_UNTRACKED` for plain top-level reads); later changes
  reach the controller through the effect.
- `onSettled` replaces Solid 1's `onMount` + `onCleanup`: it runs once in the browser after the
  first render, and the function it returns runs on disposal. It never runs during server-side
  rendering; the controller itself touches no DOM (see
  [server-side rendering](../core/concepts.md#server-side-rendering)). The `ref` callback only
  stores the element, because refs run before the element is connected.
- The subscriber writes the snapshot signal from native event handlers, from `onSettled` and
  from the effect's apply phase; the tests check that Solid's dev build reports no diagnostic for
  any of them.
- `createEffect` takes a compute function (tracks the props) and an apply function that calls
  [`update()`](../core/api.md#update) after render. A parent that sets `value` to `''` after a
  wrong code clears the cells without calling `onChange` or `onComplete`. For a controlled field,
  `onComplete` fires from this effect, once it reports the complete value the parent accepted
  (see [controlled and uncontrolled values](../core/concepts.md#controlled-and-uncontrolled-values)).
- Tracking `snapshot().value` reverts an edit when the parent keeps its `value` (an `onChange`
  that ignores the change). Leave `value` undefined for an uncontrolled field.
- `omit` (Solid 2's replacement for `splitProps`) forwards the remaining props, such as
  `aria-invalid` and `aria-describedby`, to the real input. The binder sets no `aria-*`; `label`
  is the accessible name and the cells are `aria-hidden` (see
  [accessibility](../core/dom-binder.md#accessibility)).
- `name` is read once, when the input is attached.

## Usage

`src/VerifyForm.tsx`:

```tsx
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { OtpInput } from './OtpInput';

export function VerifyForm(): JSX.Element {
  const [code, setCode] = createSignal('');
  const [status, setStatus] = createSignal('');
  const [invalid, setInvalid] = createSignal(false);

  const verify = async (value: string): Promise<void> => {
    const response = await fetch('/api/verify', {
      method: 'POST',
      body: new URLSearchParams({ code: value }),
    });
    setInvalid(!response.ok);
    setStatus(response.ok ? 'Verified.' : 'That code did not work. Try again.');
    if (!response.ok) setCode('');
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void verify(code());
      }}
    >
      <OtpInput
        label="Verification code"
        name="code"
        groups={[3, 3]}
        value={code()}
        onChange={(value) => setCode(value)}
        onComplete={verify}
        aria-invalid={invalid() ? 'true' : undefined}
        aria-describedby="otp-status"
      />
      <p id="otp-status" role="status">
        {status()}
      </p>
      <button type="submit" disabled={code().length < 6}>
        Verify
      </button>
    </form>
  );
}
```

- `onComplete` fires once per different complete code: typing, paste and SMS autofill all end
  there. The submit button covers users who prefer to confirm explicitly.
- After a wrong code the form sets `code` to `''`, marks the input invalid and announces the
  message in a `role="status"` region; focus stays in the input. More form patterns:
  [web forms](web-forms.md). Autofill and the Web OTP API: [SMS and autofill](sms-and-autofill.md).
- `aria-invalid` gets the string `'true'`. Solid 2 renders `true` as a present but empty
  attribute (`aria-invalid=""`), which assistive technologies treat as "not invalid". Boolean
  `data-*` attributes are fine as `flag || undefined`, because the CSS only checks presence.

## Solid 1.9

The same component for Solid 1.9: `splitProps` instead of `omit`, `onMount` + `onCleanup`
instead of `onSettled`, a single-function `createEffect`, `JSX` from `solid-js` and
`jsxImportSource: "solid-js"`. It passes the same tests (without the Solid 2 dev-diagnostics
check), rendered with `render` from `solid-js/web`.

<details>
<summary><code>src/OtpInput.tsx</code> for Solid 1.9</summary>

```tsx
import { createOtpController, type OtpCharset } from '@r5n/otp-core';
import { attachOtpInput } from '@r5n/otp-core/dom';
import {
  createEffect,
  createSignal,
  For,
  type JSX,
  onCleanup,
  onMount,
  splitProps,
} from 'solid-js';

type InputAttributes = Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'name' | 'ref' | 'onChange'
>;

export interface OtpInputProps extends InputAttributes {
  label: string;
  length?: number;
  groups?: readonly number[];
  charset?: OtpCharset | RegExp;
  name?: string;
  value?: string;
  onChange?: (value: string) => void;
  onComplete?: (code: string) => void;
}

export function OtpInput(props: OtpInputProps): JSX.Element {
  const [own, rest] = splitProps(props, [
    'label',
    'length',
    'groups',
    'charset',
    'name',
    'value',
    'onChange',
    'onComplete',
  ]);
  // Component bodies are untracked in Solid 1: this reads the initial props once.
  const controller = createOtpController({
    length: own.length ?? 6,
    groups: own.groups,
    charset: own.charset,
    value: own.value,
    onChange: (value) => own.onChange?.(value),
    onComplete: (code) => own.onComplete?.(code),
  });
  const [snapshot, setSnapshot] = createSignal(controller.getSnapshot());
  const unsubscribe = controller.subscribe(() => setSnapshot(controller.getSnapshot()));
  let input!: HTMLInputElement;

  onMount(() => onCleanup(attachOtpInput(input, controller, { name: own.name })));
  onCleanup(() => {
    unsubscribe();
    controller.destroy();
  });

  // Effects run after render; tracking the value on screen reverts an edit the parent refused.
  createEffect(() => {
    snapshot().value;
    controller.update({
      length: own.length ?? 6,
      groups: own.groups,
      charset: own.charset,
      value: own.value,
    });
  });

  return (
    <div
      class="otp"
      data-complete={snapshot().isComplete || undefined}
      data-focused={snapshot().isFocused || undefined}
    >
      <input {...rest} ref={input} aria-label={own.label} />
      <div class="otp-cells" aria-hidden="true">
        <For each={snapshot().slots}>
          {(slot) => (
            <div
              data-filled={slot.isFilled || undefined}
              data-active={slot.isActive || undefined}
              data-group-end={slot.isLastInGroup || undefined}
            >
              {slot.char}
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
```

</details>

Solid 1 applies writes synchronously, so a parent that changes `length` and then `groups` runs
the effect with a mismatched pair and `update()` throws a `RangeError`. Change both inside
`batch()`.

## Styling

The component renders the shared markup (`.otp`, `.otp-cells`, `data-active`, `data-filled`,
`data-complete`); use the stylesheet from [styling the cells](../core/dom-binder.md#styling-the-cells).

## Pitfalls

- Pass values, not accessors: `value={code()}`, not `value={code}`.
- Solid 2 batches writes until the next microtask: in tests call `flush()` from `solid-js` after
  rendering and after dispatching events.
- Do not create the controller inside a memo or an effect; one controller per component
  instance, reconciled with `update()`.
