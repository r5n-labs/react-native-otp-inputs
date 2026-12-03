# Vanilla JavaScript

> Verified with TypeScript 7.0.2, Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0
> (packed from this branch at 92e7860) on 2026-12-03. Level: executed. The field was mounted in
> happy-dom; typing, backspace, paste and autofill were simulated; the controller value, the
> rendered cells, `onChange`/`onComplete` and the disposer were asserted (10 tests), and the files
> type-check with `strict`, `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`. The
> "Without a build step" instructions were followed literally in Node ESM with an import-map
> resolver (no browser).

No framework, no build-time magic: a function that enhances an existing `<input>` with cells. The
plain input still works when the script has not loaded.

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

## The field (`otp-field.ts`)

```ts
import {
  createOtpController,
  type OtpController,
  type OtpControllerOptions,
  type OtpSlot,
} from '@r5n/otp-core';
import { type AttachOptions, attachOtpInput } from '@r5n/otp-core/dom';

export interface OtpField {
  readonly controller: OtpController;
  /** Undoes everything `mountOtpField` did and destroys the controller. */
  destroy(): void;
}

/**
 * Enhances `<div class="otp"><input /></div>`: the input stays the real field (see `otp.css`)
 * and a row of `aria-hidden` cells renders the controller snapshot as `data-*` attributes.
 */
export function mountOtpField(
  root: HTMLElement,
  options: OtpControllerOptions,
  attachOptions: AttachOptions = {},
): OtpField {
  const input = root.querySelector('input');
  if (input === null) {
    throw new TypeError('mountOtpField: "root" must contain an <input>, received none');
  }
  const doc = root.ownerDocument;
  const controller = createOtpController(options);
  const cells = doc.createElement('div');
  cells.className = 'otp-cells';
  cells.setAttribute('aria-hidden', 'true');
  root.append(cells);

  let rendered: readonly OtpSlot[] = [];
  const render = (): void => {
    const { slots, isComplete, isFocused } = controller.getSnapshot();
    root.toggleAttribute('data-complete', isComplete);
    root.toggleAttribute('data-focused', isFocused);
    if (slots === rendered) return;
    if (slots.length !== cells.children.length) {
      cells.replaceChildren(...slots.map(() => doc.createElement('div')));
      rendered = [];
    }
    slots.forEach((slot, index) => {
      const cell = cells.children.item(index);
      // Unchanged slots keep their identity, so only changed cells are touched.
      if (cell === null || slot === rendered[index]) return;
      cell.textContent = slot.char;
      cell.toggleAttribute('data-filled', slot.isFilled);
      cell.toggleAttribute('data-active', slot.isActive);
      cell.toggleAttribute('data-group-end', slot.isLastInGroup);
    });
    rendered = slots;
  };

  const unsubscribe = controller.subscribe(render);
  const detach = attachOtpInput(input, controller, attachOptions);
  render();

  return {
    controller,
    destroy: () => {
      detach();
      unsubscribe();
      controller.destroy();
      cells.remove();
      root.removeAttribute('data-complete');
      root.removeAttribute('data-focused');
    },
  };
}
```

- The controller is created per field and destroyed by `destroy()`; the binder's disposer runs
  first (see [disposal](../core/dom-binder.md#disposal)).
- `render` subscribes before `attachOtpInput`, so the focus state set during attach is drawn.
- Cells are rebuilt only when `length` changes; otherwise only the slots whose identity changed
  are touched ([snapshot identity](../core/concepts.md#snapshots-and-identity)).
- To change options later, call `field.controller.update({ length: 4, groups: undefined })`; the
  cells and the input's `pattern` follow.

## Usage (`index.html`, `main.ts`)

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Verify your phone</title>
    <link rel="stylesheet" href="./src/otp.css" />
    <script type="module" src="./src/main.ts"></script>
  </head>
  <body>
    <form id="verify" action="/api/verify" method="post">
      <label for="code">Verification code</label>
      <div class="otp">
        <input id="code" required aria-describedby="status" />
      </div>
      <p id="status" role="status"></p>
      <button type="submit">Verify</button>
    </form>
  </body>
</html>
```

```ts
import { mountOtpField } from './otp-field';

const form = document.querySelector<HTMLFormElement>('#verify');
const root = form?.querySelector<HTMLElement>('.otp');
const input = root?.querySelector('input');
const status = document.querySelector<HTMLElement>('#status');
if (!form || !root || !input || !status) {
  throw new Error('main: #verify, .otp, its <input> or #status is missing');
}

const { controller } = mountOtpField(
  root,
  { length: 6, groups: [3, 3], onComplete: () => form.requestSubmit() },
  { name: 'code' },
);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const response = await fetch(form.action, { method: 'POST', body: new FormData(form) });
  if (response.ok) {
    input.removeAttribute('aria-invalid');
    status.textContent = 'Verified.';
    return;
  }
  input.setAttribute('aria-invalid', 'true');
  status.textContent = 'That code did not work. Try again.';
  controller.clear();
  input.focus();
});
```

- `onComplete` calls `form.requestSubmit()`, which runs native validation (`required` plus the
  `pattern` set by the binder) and the `submit` event; `form.submit()` would skip both.
- The code is posted under `name="code"` because the binder sets the input's `name`.
- After a wrong code the field is cleared, marked `aria-invalid` and refocused, and the result is
  announced through the `role="status"` paragraph.

The [web forms recipe](web-forms.md) extends this with one request at a time, a resend countdown
and an error state that `form.reset()` clears (the binder itself applies the reset to the
controller).

## Styling

`otp.css` from [styling the cells](../core/dom-binder.md#styling-the-cells). The markup above
matches it: `.otp` wraps the input, and `mountOtpField` appends `.otp-cells`.

## Accessibility

The input keeps its `<label for>`, and the cells are `aria-hidden`. Read
[accessibility](../core/dom-binder.md#accessibility) for error and status announcements.

## Without a build step

Both entry points are plain ES modules without dependencies, so an import map works:

```html
<!-- illustrative -->
<script type="importmap">
  {
    "imports": {
      "@r5n/otp-core": "/vendor/otp-core/index.js",
      "@r5n/otp-core/dom": "/vendor/otp-core/dom.js"
    }
  }
</script>
```

Copy every `.js` file in the package's `dist/` folder to `/vendor/otp-core/`, not only `index.js`
and `dom.js`: both import a shared `chunk-<hash>.js` file whose name carries a content hash and can
change between releases. Then compile `otp-field.ts` and `main.ts` to JavaScript (or remove the
type annotations) and load the compiled `main.js` from the page instead of `main.ts`. A browser
adds no file extension to a relative import, so write the import in `main.ts` as `./otp-field.js`
(TypeScript maps it back to `otp-field.ts`).
