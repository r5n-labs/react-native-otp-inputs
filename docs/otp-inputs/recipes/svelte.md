# Svelte

> Verified with Svelte 5.59.2, `@sveltejs/vite-plugin-svelte` 7.3.2, Vite 8.4.1, Vitest 5.1.2,
> happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0 (packed from this branch at 92e7860) on 2026-12-03.
> Level: executed (12 tests mount the components with `mount`/`flushSync` and simulate typing,
> backspace, a rejected character, paste, autofill, a parent reset, a refused edit through a
> function binding, option changes, unmounting, the `use:` action and the verify form); type-checked
> with `svelte-check` 4.7.9 on TypeScript 6.0.3. Server-side rendering was not executed.

A small module that wraps a [controller](../core/api.md#createotpcontroller) in a reactive getter
and binds the `<input>` with [`attachOtpInput`](../core/dom-binder.md), as an attachment
(`{@attach}`, Svelte 5.29 and newer) or as an action (`use:`). On top of it, an `OtpInput`
component written with runes and `bind:value`. Other frameworks: [recipes index](README.md).

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

## The binding

`src/otp.svelte.ts`:

```ts
import {
  createOtpController,
  type OtpController,
  type OtpControllerOptions,
  type OtpSnapshot,
} from '@r5n/otp-core';
import { type AttachOptions, attachOtpInput } from '@r5n/otp-core/dom';
import type { Action } from 'svelte/action';
import type { Attachment } from 'svelte/attachments';
import { createSubscriber } from 'svelte/reactivity';

export interface Otp {
  readonly controller: OtpController;
  /** Reactive when read in the template, `$derived` or `$effect`; a plain read elsewhere. */
  readonly snapshot: OtpSnapshot;
  /** Binds the `<input>`: `{@attach otp.attach}` (Svelte 5.29 and newer). */
  readonly attach: Attachment<HTMLInputElement>;
}

export function createOtp(options: OtpControllerOptions, attachOptions: AttachOptions = {}): Otp {
  const controller = createOtpController(options);
  // Subscribes while something reactive reads `snapshot`, unsubscribes when nothing does.
  const subscribe = createSubscriber((update) => controller.subscribe(update));
  return {
    controller,
    get snapshot() {
      subscribe();
      return controller.getSnapshot();
    },
    attach: (input) => attachOtpInput(input, controller, attachOptions),
  };
}

export interface OtpInputParameter extends AttachOptions {
  controller: OtpController;
}

/** The same binding as an action, for `use:otpInput={{ controller }}` on any Svelte 5 version. */
export const otpInput: Action<HTMLInputElement, OtpInputParameter> = (
  input,
  { controller, ...attachOptions },
) => ({ destroy: attachOtpInput(input, controller, attachOptions) });
```

- `createSubscriber` (from `svelte/reactivity`) subscribes to the controller while the template,
  a `$derived` or an `$effect` reads `otp.snapshot`, and unsubscribes when nothing does. Reads in
  event handlers return the current snapshot without subscribing.
- `attach` is an attachment: it runs when the `<input>` is mounted, and the binder's disposer it
  returns runs when the element is removed. Attachments and actions never run during server-side
  rendering; the controller itself touches no DOM (see
  [server-side rendering](../core/concepts.md#server-side-rendering)).
- `otpInput` is the same binding as an action, for code that prefers `use:`. The Svelte docs now
  recommend attachments over actions.
- The file uses no runes, so `otp.ts` works as a name too.

## The component

`src/OtpInput.svelte`:

```svelte
<script lang="ts">
  import type { OtpCharset } from '@r5n/otp-core';
  import { onDestroy, untrack } from 'svelte';
  import type { HTMLInputAttributes } from 'svelte/elements';
  import { createOtp } from './otp.svelte';

  interface Props extends Omit<HTMLInputAttributes, 'value' | 'name' | 'children'> {
    /** Accessible name of the input, for example "Verification code". */
    label: string;
    length?: number;
    groups?: readonly number[];
    charset?: OtpCharset | RegExp;
    /** Form field name; read once, when the component is created. */
    name?: string;
    value?: string;
    oncomplete?: (code: string) => void;
  }

  let {
    label,
    length = 6,
    groups,
    charset,
    name,
    value = $bindable(''),
    oncomplete,
    ...rest
  }: Props = $props();

  // Created once with the initial props (untracked); later changes go through the effect below.
  const otp = untrack(() =>
    createOtp(
      {
        length,
        groups,
        charset,
        value,
        onChange: (next) => {
          value = next;
        },
        onComplete: (code) => oncomplete?.(code),
      },
      { name },
    ),
  );

  // Effects run after the DOM update, so props are reconciled after render. Reading the snapshot
  // value too reverts an optimistic edit when a function binding keeps the parent's value.
  $effect(() => {
    void otp.snapshot.value;
    otp.controller.update({ length, groups, charset, value });
  });

  onDestroy(() => otp.controller.destroy());
</script>

<div
  class="otp"
  data-complete={otp.snapshot.isComplete || undefined}
  data-focused={otp.snapshot.isFocused || undefined}
>
  <input {...rest} aria-label={label} {@attach otp.attach} />
  <div class="otp-cells" aria-hidden="true">
    {#each otp.snapshot.slots as slot (slot.index)}
      <div
        data-filled={slot.isFilled || undefined}
        data-active={slot.isActive || undefined}
        data-group-end={slot.isLastInGroup || undefined}
      >{slot.char}</div>
    {/each}
  </div>
</div>
```

- `untrack` creates the controller once from the initial props and makes that intent explicit
  (it also avoids the `state_referenced_locally` compiler warning). Later prop changes reach the
  controller through the `$effect`.
- `$effect` runs after the DOM update, so props are reconciled after render.
  A parent that sets `value` to `''` after a wrong code clears the cells without calling
  `oncomplete`. For a bound `value`, [`update()`](../core/api.md#update) calls `oncomplete` from
  this effect, once it reports the complete value the parent accepted (see
  [controlled and uncontrolled values](../core/concepts.md#controlled-and-uncontrolled-values)).
- Reading `otp.snapshot.value` in the effect reverts an edit when a
  [function binding](https://svelte.dev/docs/svelte/bind#Function-bindings) keeps the parent's
  value: the next `update({ value })` restores it.
- `value` is `$bindable`, so `bind:value` works; without a binding the component keeps the value
  itself.
- `{...rest}` sends `aria-invalid`, `aria-describedby`, `required` and other attributes to the
  real input. The binder sets no `aria-*`; `label` is the accessible name and the cells are
  `aria-hidden` (see [accessibility](../core/dom-binder.md#accessibility)).
- Boolean `data-*` attributes are bound to `flag || undefined`: Svelte renders `false` as the
  string `"false"`, while `undefined` removes the attribute.
- `name` and the other attach options are read once, when the component is created. `onDestroy`
  destroys the controller; the attachment's cleanup has already detached the input.

### With an action

`src/OtpInputAction.svelte` uses `use:otpInput` instead of `{@attach}`, with a fixed length:

```svelte
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { createOtp, otpInput } from './otp.svelte';

  let { oncomplete }: { oncomplete?: (code: string) => void } = $props();

  const otp = createOtp({ length: 6, onComplete: (code) => oncomplete?.(code) });
  onDestroy(() => otp.controller.destroy());
</script>

<div class="otp" data-complete={otp.snapshot.isComplete || undefined}>
  <input aria-label="Verification code" use:otpInput={{ controller: otp.controller, name: 'code' }} />
  <div class="otp-cells" aria-hidden="true">
    {#each otp.snapshot.slots as slot (slot.index)}
      <div data-filled={slot.isFilled || undefined} data-active={slot.isActive || undefined}>{slot.char}</div>
    {/each}
  </div>
</div>
```

The action ignores parameter updates: pass the controller once and change options with
`controller.update()`.

## Usage

`src/VerifyForm.svelte`:

```svelte
<script lang="ts">
  import OtpInput from './OtpInput.svelte';

  let code = $state('');
  let status = $state('');
  let invalid = $state(false);

  async function verify(value: string): Promise<void> {
    const response = await fetch('/api/verify', {
      method: 'POST',
      body: new URLSearchParams({ code: value }),
    });
    invalid = !response.ok;
    status = response.ok ? 'Verified.' : 'That code did not work. Try again.';
    if (!response.ok) code = '';
  }
</script>

<form
  onsubmit={(event) => {
    event.preventDefault();
    void verify(code);
  }}
>
  <OtpInput
    bind:value={code}
    label="Verification code"
    name="code"
    groups={[3, 3]}
    aria-invalid={invalid || undefined}
    aria-describedby="otp-status"
    oncomplete={verify}
  />
  <p id="otp-status" role="status">{status}</p>
  <button type="submit" disabled={code.length < 6}>Verify</button>
</form>
```

- `oncomplete` fires once per different complete code: typing, paste and SMS autofill all end
  there. The submit button covers users who prefer to confirm explicitly.
- After a wrong code the form sets `code` to `''`, marks the input `aria-invalid` and announces the
  message in a `role="status"` region; focus stays in the input. More form patterns:
  [web forms](web-forms.md). Autofill and the Web OTP API: [SMS and autofill](sms-and-autofill.md).

## Styling

The component renders the shared markup (`.otp`, `.otp-cells`, `data-active`, `data-filled`,
`data-complete`); use the stylesheet from [styling the cells](../core/dom-binder.md#styling-the-cells).
It works as a global stylesheet or in a `<style>` block inside `OtpInput.svelte`, because every
element it targets is rendered by that component.

## Pitfalls

- Create the controller once per component instance; do not put `createOtp` in a `$derived`.
- Changing `length` and `groups` in separate updates can briefly produce an invalid pair, and
  `update()` then throws a `RangeError`. Change both before the next flush (the effect sees both).
- In tests, `mount` does not run effects: call `flushSync()` after mounting and after dispatching
  events. Vitest must resolve the browser build of Svelte (`resolve.conditions: ['browser']`).
