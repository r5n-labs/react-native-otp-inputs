# SMS codes, autofill and paste

> Verified with TypeScript 7.0.2, Vitest 5.1.2, happy-dom 21.0.4 and `@r5n/otp-core` 0.0.0
> (packed from this branch at 92e7860) on 2026-12-03. Level: executed for the code on this page: the
> WebOTP wiring against a stubbed `navigator.credentials` (3 tests), the paste button against a
> stubbed clipboard (2 tests) and every `extractCode` example. Autofill on real devices (Safari on
> iOS and macOS, Chrome on Android) was **not** verified here; platform behaviour is taken from the
> sources linked below, checked on 2026-12-02.

A code can reach the field in four ways. Three of them need nothing beyond `attachOtpInput`.

| Path                            | Where                                                                                                                                                  | Arrives as                                   | You do                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------ |
| Keyboard or autofill suggestion | Safari 14+ on iOS, iPadOS and macOS (`autocomplete="one-time-code"`); keyboards and autofill services elsewhere                                        | an `input` event with the code inserted      | nothing: the binder applies it             |
| Paste                           | everywhere                                                                                                                                             | a `paste` event                              | nothing: the binder extracts the code      |
| WebOTP API                      | Chromium browsers on Android (Chrome 84+, Samsung Internet), and desktop Chrome and Edge 93+ for codes sent to the user's phone; not Firefox or Safari | a promise from `navigator.credentials.get()` | call [`receiveSmsCode`](#webotp-web-otpts) |
| Native bridge (hybrid apps)     | Capacitor, Cordova, React Native SMS Retriever or User Consent                                                                                         | a string, often the whole SMS                | `controller.setValue(body)`                |

Whatever the path, the controller decides: a whole code replaces the value (also when it is
inserted after digits already typed, or twice), noise around it is dropped, and `onChange` and
`onComplete` fire once. Text that holds no code is never turned into one: a pasted phone number
is rejected, and `setValue` ignores a bridge's error string (`'Timeout Error.'`), keeping what the
user typed. Browser support for WebOTP changes; check
[MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebOTP_API) and
[caniuse](https://caniuse.com/mdn-api_otpcredential) before relying on it.

## The message format

End the SMS with an origin-bound line: `@`, your host (no scheme, port or path), a space, `#` and
the code. A third-party page in an iframe adds a space and `@` plus its own host. This is the
format of the [WICG origin-bound one-time codes report](https://wicg.github.io/sms-one-time-codes/),
which [WebOTP](https://developer.chrome.com/docs/identity/web-apis/web-otp) requires and
Safari uses for [domain-bound codes](https://developer.apple.com/documentation/security/one-time-codes):
Safari and Chrome offer the code only on that domain, which stops it from being typed into a
phishing site.

```ts
const sms = '123456 is your Example code.\n\n@app.example #123456';
extractCode(sms, resolveOptions({ length: 6 })); // => '123456'
```

`extractCode` reads the origin-bound line first but does **not** check the domain; it cannot know
which page it runs on. For messages without that line it takes the first number of the right
length written without separators, and falls back to digit groups such as `123 456` only when there
is none, so a date (`12.05.26`) or a phone number before the code does not win. Two plain numbers
of the right length are still ambiguous: keep other numbers out of the text before the code, or add
the origin-bound line:

```ts
const six = resolveOptions({ length: 6 });
extractCode('Your code for order 482193 is 123456', six); // => '482193'
extractCode('Login on 12.05.26: your code is 834912', six); // => '834912'
extractCode('Your code for order 482193 is 123456\n\n@app.example #123456', six); // => '123456'
extractCode('<#> Your Example code is 123456\nFA+9qCX9VSu', six); // => '123456'
extractCode('G-123456 is your verification code.', six); // => '123456'
extractCode('Ваш код: 123 456', six); // => '123456'
extractCode('رمز التحقق ۱۲۳۴۵۶', six); // => '123456'
```

The `<#>` example is the Android SMS Retriever format (an app hash after the code), which native
bridges deliver as a whole message.

## WebOTP (`web-otp.ts`)

```ts
import type { OtpController } from '@r5n/otp-core';

// The WebOTP API is not in TypeScript's DOM library yet.
declare global {
  interface CredentialRequestOptions {
    otp?: { transport: 'sms'[] };
  }
}

/**
 * Asks the browser for a code from an incoming SMS (WebOTP API) and hands it to the controller.
 * Resolves once the code was applied or the request ended; never rejects. Pass an `AbortSignal`
 * to stop waiting, for example when the user submits the form or leaves the page.
 */
export async function receiveSmsCode(
  controller: OtpController,
  signal: AbortSignal,
): Promise<void> {
  if (!('OTPCredential' in window)) return;
  try {
    const credential = await navigator.credentials.get({ otp: { transport: ['sms'] }, signal });
    // setValue is not silent: onChange and onComplete fire as if the user had typed the code.
    if (credential && 'code' in credential && typeof credential.code === 'string') {
      controller.setValue(credential.code);
    }
  } catch {
    // Aborted, denied or unsupported: the user types or pastes the code instead.
  }
}
```

Start it when the field appears and stop it when it is no longer needed:

```ts
// illustrative
const abort = new AbortController();
form.addEventListener('submit', () => abort.abort());
void receiveSmsCode(field.controller, abort.signal);
```

- **Use `setValue`, not `input.value = code`.** Assigning to `value` fires no `input` event, so the
  controller never sees the code and the binder writes the old value back on the next change.
  `setValue` is not silent: `onComplete` fires and your form submits.
- Feature-detect with `'OTPCredential' in window`; the function does. The API needs HTTPS, and a
  cross-origin iframe needs `allow="otp-credentials"`.
- Chrome asks the user before it reads the message. A request left open shows a stale prompt
  later, so abort it on submit, on navigation or after a timeout (`AbortSignal.timeout(ms)`).

## Safari on iOS, iPadOS and macOS

- `autocomplete="one-time-code"`, set by the binder, is all Safari needs; there is no script API.
  Codes received in Messages are suggested while the input is focused.
- The input must be a real, focusable field: keep it transparent rather than hidden (see
  [styling the cells](../core/dom-binder.md#styling-the-cells)).
- Domain-bound codes are offered only on the matching domain; other SMS codes are still offered.

## Android

- Chrome and Samsung Internet support WebOTP; add `receiveSmsCode` for a one-tap flow.
- Keyboards and autofill services may also suggest a recent code. The suggestion is inserted as text
  and needs nothing extra.
- Firefox for Android has no WebOTP: users rely on suggestions or paste.

## Paste and the clipboard

The binder intercepts `paste`, so "Your code is 123-456." pasted anywhere in the field becomes
`123456`. Core never reads the clipboard by itself: browsers allow `navigator.clipboard.readText()`
only after a user gesture and may show a prompt. If you want an explicit "Paste code" button
(`paste-button.ts`):

```ts
import { extractCode, type OtpController } from '@r5n/otp-core';

/**
 * A "Paste code" button: reads the clipboard on click (a user gesture, so browsers allow it) and
 * applies the code it finds. Text without a whole code is ignored. Returns a disposer.
 */
export function bindPasteButton(button: HTMLButtonElement, controller: OtpController): () => void {
  const onClick = async (): Promise<void> => {
    const text = await navigator.clipboard.readText().catch(() => '');
    const code = extractCode(text, controller.getSnapshot().options);
    if (code !== null) controller.setValue(code);
  };
  button.addEventListener('click', onClick);
  return () => button.removeEventListener('click', onClick);
}
```

Only a whole code is applied, so a button press never leaves a half-filled field. Clipboard polling,
as `react-native-otp-inputs` v7 did, is not offered for the web: it needs a permission and reapplies
stale codes.
