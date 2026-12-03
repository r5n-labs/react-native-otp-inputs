# `@r5n/otp-core` overview

`@r5n/otp-core` is the framework-agnostic, dependency-free logic behind every one-time-code input
in this repository. It decides what each edit of a code field means: which characters are valid,
where a pasted SMS hides its code, what backspace in the middle does, which cell is active and when
the code is complete. It renders nothing. A small DOM binder, `@r5n/otp-core/dom`, connects it to
any `<input>`.

## The mental model

- **One real input, N visual cells.** A single native `<input>` (or React Native `TextInput`) sits
  transparently on top of the cells. The platform keeps owning typing, deletion, the paste menu,
  SMS autofill and screen-reader focus; you only draw the cells. There is no focus hopping between
  inputs and no key sniffing.
- **A contiguous value.** The value is a string of valid characters without holes, never longer
  than `length`. Deleting in the middle shifts the rest left, as in any text field; typing into a
  full value overwrites the character after the caret.
- **Code points as units.** One cell holds one code point; selections count code points, not
  UTF-16 units ([details](concepts.md#selections-count-code-points)).
- **The controller is the source of truth.** `createOtpController` holds the state; every native
  edit goes through `controller.input(text, selection)`; the binder writes the sanitised value and
  caret back into the field. The snapshot (`value`, `selection`, `isFocused`, `isComplete`, `slots`)
  is immutable and changes identity only when something changed.

## Core or an adapter?

| You are building with                                     | Use                                                                        |
| --------------------------------------------------------- | -------------------------------------------------------------------------- |
| React Native (including Expo)                             | `react-native-otp-inputs` (built on this package)                          |
| React DOM                                                 | `@r5n/otp-react` (built on this package)                                   |
| Vue, Svelte, Solid, Angular, Lit, web components, vanilla | `@r5n/otp-core` + `@r5n/otp-core/dom` and a [recipe](../recipes/README.md) |
| A non-DOM renderer (canvas, terminal, a native bridge)    | `@r5n/otp-core` alone: call `controller.input()` from your events          |
| Only SMS or clipboard parsing                             | [`extractCode`](api.md#extractcode)                                        |

The recipes are copy-paste code rather than packages: each is around 100 lines, tested, and yours
to adapt.

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

ESM and CommonJS builds with type declarations (one `.d.ts` and `.d.cts` per source file),
`sideEffects: false`, no dependencies. The JavaScript is ES2021. Size, as
[`bun run size`](../../../tools/size.ts) measures it: each entry bundled with `Bun.build`
(minified, no dependencies to leave out) and gzipped at level 9. The whole root entry is 4.08 kB,
`extractCode` alone 1.58 kB, and `createOtpController` with `attachOtpInput` from `/dom` 5.36 kB.
The ESM build shares code between `index.js` and `dom.js` in a `chunk-<hash>.js` file; the
CommonJS entries each carry their own copy of that shared code.

## Quick start

A complete field in plain TypeScript (`quick-start.html` and `quick-start.ts`, executed in happy-dom
with the vanilla recipe's tests). Add the stylesheet from
[styling the cells](dom-binder.md#styling-the-cells).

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

What you get without further code: digits only (`charset: 'numeric'` is the default), full-width
and Arabic-Indic digits normalised, "Your code is 123-456" pasted as `123456`, SMS code
suggestions through `autocomplete="one-time-code"`, native validation through `pattern`, the code
posted as `code`, and one `onComplete` per completed code. The [vanilla recipe](../recipes/vanilla.md)
turns this into a reusable function with cleanup.

## Next

- [Concepts](concepts.md): every rule, with executed examples.
- [API reference](api.md): every export.
- [DOM binder](dom-binder.md): attributes, events, IME, shadow DOM, styling and accessibility.
- [Recipes](../recipes/README.md): Vue, Svelte, Solid, Angular, Lit, native forms, SMS and autofill.
