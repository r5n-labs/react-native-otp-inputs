# Angular

> Verified with Angular 22.3.2 (`@angular/core`, `@angular/forms`, `@angular/compiler-cli`),
> `@angular/build` 22.3.0, TypeScript 6.0.3, Vitest 5.1.2, happy-dom 21.0.4 and
> `@r5n/otp-core` 0.0.0 (packed from this branch at 92e7860) on 2026-12-03. Level: **executed in
> happy-dom**. Every file below was compiled with strict templates (`ng build`) and exercised by 12
> tests run through the Angular CLI's Vitest builder (`ng test`) in a zoneless application: typing,
> backspace, rejected characters, paste, autofill, parent resets, option changes, Signal Forms and
> teardown. Real browsers and zone.js applications were not tested.

A standalone attribute directive owns the controller and binds the real `<input>`; a standalone
component renders the cells from the directive's snapshot signal. Everything is signals, so it
works without zone.js. See [the recipe index](README.md) for the other frameworks and
[`createOtpController`](../core/api.md#createotpcontroller) for the options.

## Install

```sh
bun add @r5n/otp-core
# or
npm i @r5n/otp-core
pnpm add @r5n/otp-core
yarn add @r5n/otp-core
```

## The directive: `otp-input.ts`

```ts
import {
  afterNextRender,
  DestroyRef,
  Directive,
  ElementRef,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { createOtpController, type OtpCharset, type OtpSnapshot } from '@r5n/otp-core';
import { attachOtpInput } from '@r5n/otp-core/dom';

/** Binds an `<input>` to a core controller and exposes the snapshot as a signal. */
@Directive({ selector: 'input[otpInput]', exportAs: 'otpInput' })
export class OtpInput {
  readonly length = input(6);
  readonly groups = input<readonly number[]>();
  readonly charset = input<OtpCharset | RegExp>();
  /** The code; bind it with `[(value)]`. */
  readonly value = model('');
  readonly complete = output<string>();

  readonly controller = createOtpController({
    length: 6,
    onChange: (code) => this.value.set(code),
    onComplete: (code) => this.complete.emit(code),
  });
  readonly #snapshot = signal<OtpSnapshot>(this.controller.getSnapshot());
  readonly snapshot = this.#snapshot.asReadonly();

  constructor() {
    const element = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    const unsubscribe = this.controller.subscribe(() => {
      this.#snapshot.set(this.controller.getSnapshot());
    });
    // Reconciles the inputs on every change; options that did not change are ignored.
    effect(() => {
      this.controller.update({
        length: this.length(),
        groups: this.groups(),
        charset: this.charset(),
        value: this.value(),
      });
    });
    let detach: (() => void) | undefined;
    // Browser only: never runs during server-side rendering.
    afterNextRender(() => {
      detach = attachOtpInput(element, this.controller);
    });
    inject(DestroyRef).onDestroy(() => {
      detach?.();
      unsubscribe();
      this.controller.destroy();
    });
  }
}
```

- The controller is created once, with placeholder options. Signal inputs are not readable in the
  constructor, so the `effect` passes the real ones to `controller.update()`. `update()` compares
  options structurally, so passing a new `groups` array with the same numbers costs nothing.
- `value` is a `model()`: user edits call `onChange`, which writes the model and emits
  `valueChange`; a value written by the parent reaches `update({ value })`, which emits no
  `valueChange` and no `complete` for it. A user's complete code is emitted as `complete` when
  the effect reports it back through `update({ value })`, after change detection. See
  [controlled and uncontrolled values](../core/concepts.md#controlled-and-uncontrolled-values).
- `afterNextRender` runs only in the browser, after the first render, so server rendering never
  touches the DOM binder. `DestroyRef` undoes everything: the binder disposer restores the input's
  attributes, then the subscription and the controller go.
- `controller` is public for imperative use, for example `controller.setValue(smsText)` with text
  from the [Web OTP API](sms-and-autofill.md).

## The component: `otp-field.ts`

```ts
import { Component, input, model, output, viewChild } from '@angular/core';
import type { OtpCharset } from '@r5n/otp-core';
import { OtpInput } from './otp-input';

@Component({
  selector: 'otp-field',
  imports: [OtpInput],
  styleUrl: './otp-field.css',
  template: `
    <div
      class="otp"
      [attr.data-complete]="otp.snapshot().isComplete ? '' : null"
      [attr.data-focused]="otp.snapshot().isFocused ? '' : null"
    >
      <input
        otpInput
        #otp="otpInput"
        [length]="length()"
        [groups]="groups()"
        [charset]="charset()"
        [(value)]="value"
        (complete)="complete.emit($event)"
        (blur)="touch.emit()"
        [attr.name]="name()"
        [attr.aria-label]="label()"
        [attr.aria-invalid]="invalid() ? 'true' : null"
      />
      <div class="otp-cells" aria-hidden="true">
        @for (slot of otp.snapshot().slots; track slot.index) {
          <div
            [attr.data-filled]="slot.isFilled ? '' : null"
            [attr.data-active]="slot.isActive ? '' : null"
            [attr.data-group-end]="slot.isLastInGroup ? '' : null"
          >{{ slot.char }}</div>
        }
      </div>
    </div>
  `,
})
export class OtpField {
  readonly length = input(6);
  readonly groups = input<readonly number[]>();
  readonly charset = input<OtpCharset | RegExp>();
  readonly name = input<string>();
  readonly label = input('One-time code');
  readonly invalid = input(false);
  /** Two-way bindable code. With `invalid` and `touch` it makes this a Signal Forms control. */
  readonly value = model('');
  readonly complete = output<string>();
  readonly touch = output<void>();

  private readonly otp = viewChild.required(OtpInput);

  /** Clears the code as a user-visible change: `valueChange('')` reaches the parent. */
  clear(): void {
    this.otp().controller.clear();
  }
}
```

- `#otp="otpInput"` exposes the directive (`exportAs`), so the template reads
  `otp.snapshot()` directly; cells are re-rendered only when the snapshot changes.
- Boolean `data-*` attributes are present or absent (`'' : null`), which is what the shared CSS
  selects on.
- The binder sets no `aria-*` attributes: `label` becomes the input's `aria-label` and the cells
  are `aria-hidden`. See [accessibility](../core/dom-binder.md#accessibility).
- `name` is bound to the real input, so the code is posted with a surrounding native `<form>`
  (see [web forms](web-forms.md)).
- `clear()` clears through the controller, which emits `valueChange('')`. Use it when you need
  to reset in the same task as a change (see [pitfalls](#pitfalls)).
- `otp-field.css` is a copy of the shared stylesheet from
  [styling the cells](../core/dom-binder.md#styling-the-cells). Emulated view encapsulation
  scopes it to the component.

## Usage

### Two-way binding: `verify-page.ts`

```ts
import { Component, Injectable, inject, signal } from '@angular/core';
import { OtpField } from './otp/otp-field';

@Injectable({ providedIn: 'root' })
export class CodeVerifier {
  async verify(code: string): Promise<boolean> {
    const response = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    return response.ok;
  }
}

@Component({
  selector: 'app-verify-page',
  imports: [OtpField],
  template: `
    <form (submit)="$event.preventDefault(); verify(code())">
      <otp-field
        name="code"
        label="Verification code, 6 digits"
        [groups]="[3, 3]"
        [invalid]="invalid()"
        [(value)]="code"
        (complete)="verify($event)"
      />
      <p role="status">{{ status() }}</p>
      <button type="submit" [disabled]="code().length < 6">Verify</button>
    </form>
  `,
})
export class VerifyPage {
  protected readonly code = signal('');
  protected readonly invalid = signal(false);
  protected readonly status = signal('');
  readonly #verifier = inject(CodeVerifier);

  protected async verify(code: string): Promise<void> {
    const ok = await this.#verifier.verify(code);
    this.invalid.set(!ok);
    this.status.set(ok ? 'Verified.' : 'That code did not work. Try again.');
    if (!ok) this.code.set('');
  }
}
```

The test types a wrong code (the page clears the field, sets `aria-invalid` and keeps focus),
then pastes the right one. The code is also in `new FormData(form)` under `code`.

### Signal Forms: `code-form.ts`

`OtpField` has a `value` model, an `invalid` input and a `touch` output, so it satisfies
`FormValueControl<string>` from `@angular/forms/signals` (stable in Angular 22) without extra
code:

```ts
import { Component, signal } from '@angular/core';
import { FormField, form, pattern, required } from '@angular/forms/signals';
import { OtpField } from './otp/otp-field';

@Component({
  selector: 'app-code-form',
  imports: [FormField, OtpField],
  template: `
    <form novalidate>
      <otp-field label="Verification code, 6 digits" [formField]="codeForm.code" />
      <button type="submit" [disabled]="codeForm().invalid()">Verify</button>
    </form>
  `,
})
export class CodeForm {
  readonly model = signal({ code: '' });
  readonly codeForm = form(this.model, (path) => {
    required(path.code);
    pattern(path.code, /^[0-9]{6}$/);
  });
}
```

The test checks that typing updates `model().code`, that validity follows (`required`,
`pattern`), and that setting the model to `{ code: '' }` clears the cells. Reactive Forms
(`formControlName`) need a `ControlValueAccessor`, which this recipe does not include.

## Styling

Use the shared stylesheet and the state attributes described in
[styling the cells](../core/dom-binder.md#styling-the-cells): `data-active`, `data-filled`,
`data-group-end` on cells, `data-complete` and `data-focused` on `.otp`, and
`aria-invalid="true"` on the input for a rejected code.

## Pitfalls

- **Zoneless change detection.** The binder's listeners are plain DOM listeners. Updates reach
  the view only because the directive writes signals (`#snapshot`, `value`); keep it that way if
  you change the recipe. In tests, `await fixture.whenStable()` after simulated events.
- **Server rendering.** The component renders the controller's initial state on the server; the
  binder attaches in the browser through `afterNextRender`, after the first client render (Angular
  does not guarantee that hydration has finished by then; the binder only reads and writes the
  input it is given). Pass the same `value` on both sides.
- **Resetting in the same task as a change.** Angular updates a binding only when its expression
  changed since the last check. A handler such as `(complete)="code.set('')"` runs before the
  parent was checked with the new code, so the binding still holds `''` and the reset is lost: the
  parent signal reads `''` while the field shows the code. Call `field.clear()` (template
  reference `#field`) instead, or reset after an `await`, as `verify-page.ts` does.
- **One-way `[value]`.** Without `(valueChange)` or `[(value)]`, user edits stay in the field and
  the parent's value is applied again only when it changes. There is no revert to the parent's
  value, unlike React's controlled inputs.
