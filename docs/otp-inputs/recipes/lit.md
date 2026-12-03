# Lit

> Verified with Lit 3.3.3 (`lit-html` 3.3.3, `@lit/reactive-element` 2.1.2), TypeScript 7.0.2,
> Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0 (packed from this branch at 92e7860)
> on 2026-12-03. Level: **executed in happy-dom** (10 tests: typing with focus inside the shadow
> root, backspace, rejected characters, paste, autofill, external resets, disconnect and reconnect,
> and the page script below), and type-checked with `tsc` in strict mode. Form association is **only
> partly verified**: happy-dom 21 has no `attachInternals()` (and jsdom 31's `ElementInternals` has
> no `setFormValue` or `setValidity`), so the tests replace it with a stub that records
> `setFormValue` and `setValidity` and mirrors the value into a hidden input. Native `FormData`,
> constraint validation, `form.reset()`, `delegatesFocus` and real browsers were not tested.

A form-associated custom element, `<otp-field>`, renders the real `<input>` and the cells in its
shadow root. A reactive controller connects it to the core controller and the DOM binder. See
[the recipe index](README.md) for other frameworks and
[`createOtpController`](../core/api.md#createotpcontroller) for the options.

## Install

```sh
bun add @r5n/otp-core lit
# or
npm i @r5n/otp-core lit
pnpm add @r5n/otp-core lit
yarn add @r5n/otp-core lit
```

## The reactive controller: `otp-binding.ts`

```ts
import {
  createOtpController,
  type OtpController,
  type OtpControllerOptions,
  type OtpSnapshot,
} from '@r5n/otp-core';
import { type AttachOptions, attachOtpInput } from '@r5n/otp-core/dom';
import type { ReactiveControllerHost } from 'lit';

export interface OtpBinding {
  readonly controller: OtpController;
  /** The current snapshot; read it in `render()`. */
  readonly snapshot: OtpSnapshot;
  /** Binds the rendered `<input>`; call it from `firstUpdated`. */
  attach(input: HTMLInputElement): void;
}

/**
 * Adds a reactive controller that re-renders the host on every snapshot change and keeps the
 * input bound while the host is connected (also after it is moved and re-connected).
 */
export function addOtpBinding(
  host: ReactiveControllerHost,
  options: OtpControllerOptions,
  attachOptions: AttachOptions = {},
): OtpBinding {
  const controller = createOtpController(options);
  let input: HTMLInputElement | undefined;
  let connected = false;
  let unsubscribe: (() => void) | undefined;
  let detach: (() => void) | undefined;

  const bind = (): void => {
    if (connected && input && !detach) detach = attachOtpInput(input, controller, attachOptions);
  };

  host.addController({
    hostConnected: () => {
      connected = true;
      unsubscribe = controller.subscribe(() => host.requestUpdate());
      bind();
    },
    hostDisconnected: () => {
      connected = false;
      detach?.();
      detach = undefined;
      unsubscribe?.();
      unsubscribe = undefined;
    },
  });

  return {
    controller,
    get snapshot() {
      return controller.getSnapshot();
    },
    attach: (element) => {
      input = element;
      bind();
    },
  };
}
```

- The core controller lives as long as the element. Disconnecting only detaches the binder (which
  restores the input's attributes) and unsubscribes, so an element moved in the DOM keeps its
  value and binds again on reconnect.
- `host.requestUpdate()` schedules one render per microtask however many snapshots arrive.

## The element: `otp-field.ts`

```ts
import type { OtpCharset } from '@r5n/otp-core';
import { html, LitElement, nothing, type PropertyValues } from 'lit';
import { addOtpBinding } from './otp-binding';
import { otpFieldStyles } from './otp-field-styles';

/**
 * `<otp-field name="code" label="Verification code">`: a form-associated code field. Events:
 * `otp-change` and `otp-complete` (`detail` is the code). Setting `value` is silent.
 */
export class OtpFieldElement extends LitElement {
  static formAssociated = true;
  static override shadowRootOptions: ShadowRootInit = {
    ...LitElement.shadowRootOptions,
    delegatesFocus: true,
  };
  static override properties = {
    length: { type: Number },
    groups: { attribute: false },
    charset: { attribute: false },
    label: {},
    name: { reflect: true },
    invalid: { type: Boolean },
    value: {},
  };
  static override styles = otpFieldStyles;

  declare length: number;
  declare groups: readonly number[] | undefined;
  declare charset: OtpCharset | RegExp | undefined;
  declare label: string;
  declare name: string | undefined;
  declare invalid: boolean;
  declare value: string;

  readonly #internals = this.attachInternals();
  readonly #otp = addOtpBinding(this, {
    length: 6,
    onChange: (code) => {
      this.value = code;
      // Report before the events: an `otp-complete` listener may submit the form right away.
      this.#report();
      this.#emit('otp-change', code);
    },
    onComplete: (code) => this.#emit('otp-complete', code),
  });

  constructor() {
    super();
    this.length = 6;
    this.label = 'One-time code';
    this.invalid = false;
    this.value = '';
  }

  /** Focuses the inner input (`delegatesFocus` covers clicks on the host and its label). */
  override focus(options?: FocusOptions): void {
    this.renderRoot.querySelector('input')?.focus(options);
  }

  /** Called by the form on `form.reset()`. */
  formResetCallback(): void {
    this.value = '';
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (['length', 'groups', 'charset', 'value'].some((key) => changed.has(key))) {
      const { length, groups, charset, value } = this;
      this.#otp.controller.update({ length, groups, charset, value });
    }
  }

  protected override firstUpdated(): void {
    const input = this.renderRoot.querySelector('input');
    if (input) this.#otp.attach(input);
  }

  protected override updated(): void {
    this.#report();
  }

  protected override render(): unknown {
    const { slots, isComplete, isFocused } = this.#otp.snapshot;
    return html`
      <div class="otp" ?data-complete=${isComplete} ?data-focused=${isFocused}>
        <input aria-label=${this.label} aria-invalid=${this.invalid ? 'true' : nothing} />
        <div class="otp-cells" aria-hidden="true">
          ${slots.map(
            (slot) =>
              html`<div
                ?data-filled=${slot.isFilled}
                ?data-active=${slot.isActive}
                ?data-group-end=${slot.isLastInGroup}
              >${slot.char}</div>`,
          )}
        </div>
      </div>
    `;
  }

  #report(): void {
    const { value, isComplete, options } = this.#otp.snapshot;
    this.#internals.setFormValue(value);
    this.#internals.setValidity(
      isComplete ? {} : value === '' ? { valueMissing: true } : { tooShort: true },
      isComplete ? '' : `Enter all ${options.length} characters.`,
      this.renderRoot.querySelector('input') ?? undefined,
    );
  }

  #emit(type: 'otp-change' | 'otp-complete', code: string): void {
    this.dispatchEvent(new CustomEvent(type, { detail: code, bubbles: true, composed: true }));
  }
}

customElements.define('otp-field', OtpFieldElement);

declare global {
  interface HTMLElementTagNameMap {
    'otp-field': OtpFieldElement;
  }
}
```

- Properties are declared with `static properties` and `declare` fields, so no decorators or
  `useDefineForClassFields` settings are needed.
- `willUpdate` passes `length`, `groups`, `charset` and `value` to `controller.update()` before
  each render. Setting `value` from outside is silent: no `otp-change`, no `otp-complete`. A
  user edit writes `value` back first, so the following `update()` changes nothing, but it
  confirms a complete code: `otp-complete` is dispatched from that `willUpdate`, one microtask
  after the edit. See
  [controlled and uncontrolled values](../core/concepts.md#controlled-and-uncontrolled-values).
- The form value and validity are reported in `onChange`, **before** the events, and again after
  every render. Reporting only in `updated()` would be one microtask late: an `otp-complete`
  listener that calls `form.requestSubmit()` would post the previous value. The tests assert
  that `new FormData(form)` already holds the code inside the `otp-complete` listener.
- The inner input has no `name`: an input inside a shadow root never submits with an outer form.
  The element itself is the form control (`static formAssociated = true`), named by its own
  `name` attribute. An incomplete code reports `valueMissing` or `tooShort`, anchored to the inner
  input, so a browser blocks native submission and shows the message there (not tested here;
  the tests assert the reported flags, message and anchor).
- The binder sets no `aria-*` attributes: `label` becomes the inner input's `aria-label` and the
  cells are `aria-hidden`. A `<label>` element around `<otp-field>` names the host, not the inner
  input, so pass `label` as well. See [accessibility](../core/dom-binder.md#accessibility).
- `focus()` forwards to the inner input; `delegatesFocus` does the same for clicks and tabbing.

### Styles: `otp-field-styles.ts`

The shared stylesheet from [styling the cells](../core/dom-binder.md#styling-the-cells), scoped
to the shadow root, plus a `:host` rule:

```ts
import { css } from 'lit';

/** The shared cell styles (`otp.css`), scoped to the shadow root, plus a `:host` rule. */
export const otpFieldStyles = css`
  :host {
    display: inline-block;
  }

  /* The root is the positioning context and the one touch target. */
  .otp {
    position: relative;
    display: inline-block;
  }

  /* The real input covers every cell, on top, fully transparent but still interactive. */
  .otp > input {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: transparent;
    caret-color: transparent;
    font-size: 16px; /* 16px or more stops iOS Safari from zooming on focus */
  }

  .otp > input::selection {
    background: transparent;
  }

  /* Hide the autofill highlight some browsers paint over the field. */
  .otp > input:autofill {
    -webkit-text-fill-color: transparent;
    transition: background-color 9999s;
  }

  .otp-cells {
    display: flex;
    gap: 0.5rem;
  }

  .otp-cells > div {
    display: grid;
    place-items: center;
    width: 2.5rem;
    height: 3rem;
    border: 1px solid #8a8f98;
    border-radius: 0.375rem;
    font-family: ui-monospace, monospace;
    font-size: 1.5rem;
    line-height: 1;
  }

  .otp-cells > [data-group-end]:not(:last-child) {
    margin-inline-end: 1rem;
  }

  .otp-cells > [data-filled] {
    border-color: #3b4250;
  }

  .otp-cells > [data-active] {
    border-color: #2563eb;
    box-shadow: 0 0 0 2px rgb(37 99 235 / 35%);
  }

  .otp[data-complete] .otp-cells > div {
    border-color: #15803d;
  }

  .otp:has(> input[aria-invalid="true"]) .otp-cells > div {
    border-color: #b91c1c;
  }
`;
```

## Usage

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Verify your phone</title>
    <script type="module" src="./src/main.ts"></script>
  </head>
  <body>
    <form id="verify" action="/api/verify" method="post">
      <otp-field name="code" label="Verification code, 6 digits"></otp-field>
      <p id="status" role="status"></p>
      <button type="submit">Verify</button>
    </form>
  </body>
</html>
```

`main.ts`:

```ts
import './otp-field';

const form = document.querySelector<HTMLFormElement>('#verify');
const field = form?.querySelector('otp-field');
const status = document.querySelector<HTMLElement>('#status');
if (!form || !field || !status) throw new Error('main: #verify, <otp-field> or #status is missing');

field.groups = [3, 3];
field.addEventListener('otp-complete', () => form.requestSubmit());

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const response = await fetch(form.action, { method: 'POST', body: new FormData(form) });
  field.invalid = !response.ok;
  status.textContent = response.ok ? 'Verified.' : 'That code did not work. Try again.';
  if (response.ok) return;
  field.value = '';
  field.focus();
});
```

The test types a wrong code (the field clears, gets `aria-invalid` and keeps focus), then pastes
the right one, and checks the posted `code` values.

## Styling

Style the cells through the state attributes described in
[styling the cells](../core/dom-binder.md#styling-the-cells): `data-active`, `data-filled`,
`data-group-end` on cells, `data-complete` and `data-focused` on `.otp`, and `aria-invalid` on
the input. They live in the shadow root, so page CSS cannot reach them; expose hooks with
`part` attributes or CSS custom properties if the page needs to restyle the cells.

## Pitfalls

- **Forms and shadow DOM.** Do not rely on `name` of the inner input; use form association as
  above. Without it, `FormData` and native submission never see the code.
- **Server rendering.** With `@lit-labs/ssr` the template renders the controller's initial state,
  but `firstUpdated` and the reactive controller's `hostConnected` run only in the browser, so the
  binder attaches after the element upgrades on the client. Whether the SSR DOM shim of your
  version provides `attachInternals()` was not tested; guard it if your server render fails there.
- **Testing in happy-dom or jsdom.** Neither supports form-associated custom elements, and
  happy-dom 21 did not move focus into the shadow root on `host.focus()` with `delegatesFocus`.
  Stub `attachInternals()` (the recipe's tests do) and call `focus()` on the element, which the
  recipe forwards explicitly. The tests call `formResetCallback()` directly.
