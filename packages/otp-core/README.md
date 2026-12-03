# @r5n/otp-core

Framework-agnostic logic for one-time-code inputs, with no dependencies. It filters and normalises
characters, finds codes in pasted or autofilled SMS text, maps native edits and carets, detects
completion and computes the state of every cell. It renders nothing: one real `<input>` (or React
Native `TextInput`) stays in charge of typing, paste, SMS autofill and accessibility, and you draw
the cells. `@r5n/otp-core/dom` binds any `<input>` without a framework.

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

ESM and CommonJS with type declarations, `sideEffects: false`, JavaScript at ES2021. Minified and
gzipped at level 9 (`bun run size` in the repository): 4.08 kB for the whole root entry, 1.58 kB for
`extractCode` alone, and 5.36 kB for `createOtpController` with `attachOtpInput` from `/dom`.

## Quick start

A complete field in plain TypeScript. Add the stylesheet from the
[DOM binder guide](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/core/dom-binder.md#styling-the-cells).

```html
<form action="/verify" method="post">
  <label for="code">Verification code</label>
  <div class="otp">
    <input id="code" required />
    <div class="otp-cells" aria-hidden="true"></div>
  </div>
  <button type="submit">Verify</button>
</form>
```

```ts
import { createOtpController } from '@r5n/otp-core';
import { attachOtpInput } from '@r5n/otp-core/dom';

const form = document.querySelector('form');
const input = form?.querySelector('input');
const cells = form?.querySelector('.otp-cells');
if (!form || !input || !cells) throw new Error('quick start: form, input or .otp-cells missing');

const otp = createOtpController({
  length: 6,
  onComplete: () => form.requestSubmit(),
});

const render = (): void => {
  const { slots } = otp.getSnapshot();
  cells.replaceChildren(
    ...slots.map((slot) => {
      const cell = document.createElement('div');
      cell.textContent = slot.char;
      cell.toggleAttribute('data-filled', slot.isFilled);
      cell.toggleAttribute('data-active', slot.isActive);
      return cell;
    }),
  );
};

otp.subscribe(render);
render();
attachOtpInput(input, otp, { name: 'code' });
```

Without the DOM, feed native events to the controller yourself:

```ts
import { createOtpController } from '@r5n/otp-core';

const otp = createOtpController({ length: 6, groups: [3, 3] });
otp.input('Your code is 123-456.');
otp.getSnapshot().value; // => '123456'
otp.getSnapshot().slots[3]?.groupIndex; // => 1
otp.setValue('<#> 654321 FA+9qCX9VSu');
otp.getSnapshot().value; // => '654321'
```

## Features

- **One input, N cells.** No focus hopping and no key sniffing: works with every keyboard, the
  paste menu, `autocomplete="one-time-code"` and screen readers.
- **Characters**: `numeric` (default), `alphanumeric`, `alphabetic`, `any` or a `RegExp`, with
  `casing`. Full-width and Arabic-Indic digits are normalised; invisible characters are dropped.
- **Code extraction**: `extractCode` finds the code in SMS and clipboard text ("Your code is
  123-456.", `<#> 123456 ...`, `@example.com #123456`) in linear time, or returns `null`.
- **Edit semantics**: a pasted or autofilled whole code replaces the value; a partial paste is
  inserted at the caret; typing into a full value overwrites; deletion keeps the value contiguous;
  text without a code (a phone number, an error message) is never turned into one.
- **Callbacks**: `onChange` once per change; `onComplete` for every different complete value, and
  in controlled mode only once the parent confirms it; neither for `defaultValue`, the parent's
  own values or silent sets.
- **Controlled or uncontrolled**, with options compared by content, so adapters can pass props on
  every render.
- **Immutable snapshots** with stable identity for `useSyncExternalStore`, signals and stores.
- **DOM binder**: one-time-code attributes, no truncating `maxlength`, paste interception, IME-safe,
  no edits of read-only or disabled inputs, follows `form.reset()`, keeps text typed before
  hydration, no undo history that replays rejected keys, shadow DOM, safe to import during
  server-side rendering, full disposal.

## Frameworks

| Environment             | Use                              | Verified                                                        |
| ----------------------- | -------------------------------- | --------------------------------------------------------------- |
| React Native            | [`@r5n/otp-react-native`][rn]    | that package's tests                                            |
| React DOM               | [`@r5n/otp-react`][react]        | that package's tests                                            |
| Vanilla, web components | this package + [recipe][vanilla] | executed in happy-dom, type-checked                             |
| Vue 3.5                 | this package + [recipe][vue]     | executed in happy-dom (Vue 3.5.46), `vue-tsc`                   |
| Svelte 5                | this package + [recipe][svelte]  | executed in happy-dom (Svelte 5.59.2), `svelte-check`           |
| Solid 2 and 1.9         | this package + [recipe][solid]   | executed in happy-dom (Solid 2.0.4 and 1.9.20), `tsc`           |
| Angular 22              | this package + [recipe][angular] | executed with `ng test` in happy-dom (Angular 22.3.2)           |
| Lit 3                   | this package + [recipe][lit]     | executed in happy-dom (Lit 3.3.3); form association with a stub |

Recipes are copy-paste code, verified on 2026-12-02 against this package; none has been run in a
real browser or on a device yet.

## Documentation

- [Overview](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/core/overview.md):
  the mental model and when to use core.
- [Concepts](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/core/concepts.md):
  every rule, with executed examples.
- [API reference](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/core/api.md):
  every export.
- [DOM binder](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/core/dom-binder.md):
  attributes, events, IME, styling and accessibility.
- [Recipes](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/README.md),
  including [native forms][forms] and [SMS, autofill and paste][sms].

Known limitations: cells hold code points, not grapheme clusters; keyboards that compose words
(Gboard on text fields) update the cells when a word is committed; at most 32 characters.

## Licence

MIT

[rn]: https://github.com/r5n-labs/react-native-otp-inputs/tree/develop/packages/otp-react-native
[react]: https://github.com/r5n-labs/react-native-otp-inputs/tree/develop/packages/otp-react
[vanilla]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/vanilla.md
[vue]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/vue.md
[svelte]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/svelte.md
[solid]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/solid.md
[angular]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/angular.md
[lit]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/lit.md
[forms]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/web-forms.md
[sms]: https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/recipes/sms-and-autofill.md
