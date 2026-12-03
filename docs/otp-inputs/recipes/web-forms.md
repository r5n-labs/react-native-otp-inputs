# Native forms

> Verified with TypeScript 7.0.2, Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0
> (packed from this branch at 92e7860) on 2026-12-03. Level: executed. Submission on completion,
> `FormData`, constraint validation, a failed and a rejected request, a completion while a request
> is pending, the resend countdown (fake timers) and `form.reset()` were asserted (8 tests).
> Password-manager behaviour is not testable in happy-dom and is described from vendor
> documentation.

How a code field built on `@r5n/otp-core/dom` takes part in a plain `<form>`, with the patterns
most verification screens need. The same rules apply inside any framework: the recipes for
[Vue](vue.md), [Svelte](svelte.md), [Solid](solid.md), [Angular](angular.md) and [Lit](lit.md)
reuse them.

## The rules

- **`name`**: pass `{ name: 'code' }` to `attachOtpInput` (or put `name` on the input). The field is
  a real input, so `FormData`, a classic `POST` and server-side frameworks see the code.
- **Validation**: the binder sets `pattern` for the built-in charsets (`[0-9]{6}` for six digits).
  Add `required`, or an empty field counts as valid. A `title` is appended to the browser's
  message.
- **Submit on completion**: call `form.requestSubmit()` in `onComplete`. It runs validation and
  dispatches `submit`, like a click on the submit button. `form.submit()` skips both, so your
  `submit` handler never runs.
- **Enter** submits as usual: the binder never intercepts keys.
- **One request at a time**: `onComplete` fires again whenever the user produces a _different_
  complete code (an edit, a new paste), so guard the submit handler while a request is pending.
- **Wrong code**: clear the controller (`controller.clear()`), set `aria-invalid="true"`, announce
  the error in a `role="status"` region and move focus back to the input. Remove `aria-invalid` on
  the next change.
- **`form.reset()`** restores the input's `value` attribute without an `input` event. The binder
  [applies it to the controller](../core/dom-binder.md#form-reset) once the fields are reset, with
  a non-silent `setValue`, so `onChange` fires. Reset your own state (`aria-invalid`, status text)
  in a `reset` listener; clearing the controller there as well updates the cells at once instead
  of one task later.

## The markup (`verify-form.html`)

```html
<form class="verify" action="/api/verify" method="post">
  <label for="code">Enter the 6-digit code we sent to your phone</label>
  <div class="otp">
    <input id="code" required title="6 digits" aria-describedby="code-status" />
  </div>
  <p id="code-status" role="status"></p>
  <button type="submit">Verify</button>
  <button type="button" data-resend>Resend code</button>
</form>
```

## The wiring (`verify-form.ts`)

```ts
import { mountOtpField } from './otp-field';

export interface VerifyFormOptions {
  /** Resolves `true` when the server accepts the code. */
  verify: (code: string) => Promise<boolean>;
  /** Asks the server to send a new code. */
  resend: () => Promise<void>;
  /** Seconds before another code can be requested. */
  resendDelay?: number;
}

/**
 * Wires `verify-form.html`: submit on completion, one request at a time, clear and refocus after a
 * wrong code, a resend button with a countdown, and `form.reset()` support. Returns a disposer.
 */
export function enhanceVerifyForm(
  form: HTMLFormElement,
  { verify, resend, resendDelay = 30 }: VerifyFormOptions,
): () => void {
  const root = form.querySelector<HTMLElement>('.otp');
  const input = root?.querySelector('input');
  const status = form.querySelector<HTMLElement>('[role="status"]');
  const resendButton = form.querySelector<HTMLButtonElement>('button[data-resend]');
  if (!root || !input || !status || !resendButton) {
    throw new TypeError(
      'enhanceVerifyForm: "form" must contain .otp > input, [role="status"] and button[data-resend]',
    );
  }

  const field = mountOtpField(
    root,
    {
      length: 6,
      // Typing after an error starts a new attempt.
      onChange: () => input.removeAttribute('aria-invalid'),
      // requestSubmit() runs constraint validation and the submit event; submit() skips both.
      onComplete: () => form.requestSubmit(),
    },
    { name: 'code' },
  );

  let pending = false;
  const onSubmit = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    const code = new FormData(form).get('code');
    if (pending || typeof code !== 'string') return;
    pending = true;
    form.setAttribute('aria-busy', 'true');
    let message = 'That code did not work. Check the message and try again.';
    try {
      if (await verify(code)) {
        status.textContent = 'Verified.';
        return;
      }
    } catch {
      message = 'Could not check the code. Try again.';
    } finally {
      pending = false;
      form.removeAttribute('aria-busy');
    }
    field.controller.clear();
    input.setAttribute('aria-invalid', 'true');
    status.textContent = message;
    input.focus();
  };

  let countdown: ReturnType<typeof setInterval> | undefined;
  const startCountdown = (): void => {
    let left = resendDelay;
    resendButton.disabled = true;
    resendButton.textContent = `Resend code (${left} s)`;
    clearInterval(countdown);
    countdown = setInterval(() => {
      left -= 1;
      if (left > 0) {
        resendButton.textContent = `Resend code (${left} s)`;
        return;
      }
      clearInterval(countdown);
      resendButton.disabled = false;
      resendButton.textContent = 'Resend code';
    }, 1000);
  };

  const onResend = async (): Promise<void> => {
    field.controller.clear();
    input.removeAttribute('aria-invalid');
    startCountdown();
    input.focus();
    try {
      await resend();
      status.textContent = 'We sent you a new code.';
    } catch {
      status.textContent = 'Could not send a new code. Try again shortly.';
    }
  };

  // The binder applies form.reset() to the controller one task later; clearing it here updates
  // the cells at once. The error state is the form's own.
  const onReset = (): void => {
    field.controller.clear();
    input.removeAttribute('aria-invalid');
    status.textContent = '';
  };

  form.addEventListener('submit', onSubmit);
  form.addEventListener('reset', onReset);
  resendButton.addEventListener('click', onResend);
  startCountdown();

  return () => {
    clearInterval(countdown);
    form.removeEventListener('submit', onSubmit);
    form.removeEventListener('reset', onReset);
    resendButton.removeEventListener('click', onResend);
    field.destroy();
  };
}
```

It builds on `mountOtpField` from the [vanilla recipe](vanilla.md). `verify` and `resend` are
yours, typically a `fetch` to your server:

```ts
// illustrative
const form = document.querySelector<HTMLFormElement>('form.verify');
if (form) {
  enhanceVerifyForm(form, {
    verify: async (code) => (await fetch('/api/verify', { method: 'POST', body: code })).ok,
    resend: async () => {
      await fetch('/api/resend', { method: 'POST' });
    },
  });
}
```

Notes on the code:

- `clear()` is not silent: it fires `onChange('')`, which removes `aria-invalid`, so the wrong-code
  branch sets `aria-invalid` after clearing.
- The countdown starts on load because the page was reached right after a code was sent.
- The submit handler reads the code from `FormData`, the same value the server would receive.

## Password managers

`autocomplete="one-time-code"` tells browsers and password managers that the field takes a one-time
code. Some managers store authenticator (TOTP) secrets and fill such fields, which is useful for
two-factor screens, so do not opt out by default.

If a manager's inline icon covers the cells, or it offers saved passwords in a field that only
takes SMS codes, the vendors document attributes to ignore one field. They are vendor-specific and
change over time; check each vendor's documentation:

- 1Password: `data-1p-ignore`
  ([compatible website design](https://developer.1password.com/docs/web/compatible-website-design/));
- LastPass: `data-lpignore="true"`;
- Bitwarden: `data-bwignore`;
- Dashlane: `data-form-type="other"`.

Put them in the HTML rather than adding them later: some managers classify fields when the page is
loaded or the field is first focused.

## Resetting from the server side

After a failed verification many apps re-render the form. Render the input empty (or with the
submitted value, `value="..."`) and let the binder take over: on attach the controller's value
replaces the native text, so create the controller with `defaultValue: input.value` if you want to
keep what the server rendered.
