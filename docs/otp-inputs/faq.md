# FAQ

Short answers with links to the full pages. "RN" means `react-native-otp-inputs`, "web" means
`@r5n/otp-react`.

## How do I style the focused box?

RN: `focusedCellStyle`, applied to the active cell while the input has focus. For anything more,
`renderCell` receives `isActive`.

```tsx
import { OtpInput } from 'react-native-otp-inputs';

export function FocusedBox() {
  return <OtpInput length={6} focusedCellStyle={{ borderColor: '#0A84FF', borderWidth: 2 }} />;
}
```

Web: `[data-otp-slot][data-active]` in CSS, or `data-active:` in Tailwind. See
[RN styling](react-native/styling.md#states-and-precedence) and
[web styling](react/styling.md#data-attributes). Filled cells have their own style too
(`filledCellStyle`, `[data-filled]`).

## How do I clear the input after a wrong code?

Controlled: set `value` to `''` and set `error`. Your own changes to `value` fire no callbacks, and
the input keeps focus. Uncontrolled: `ref.current?.clear()`, which fires `onChange('')`. Either way,
`onComplete` fires again for the next complete code, even the same one. See
[RN forms](react-native/forms-and-validation.md#clearing-after-a-wrong-code) and
[web forms](react/forms.md#clearing-after-a-wrong-code).

## Can I clear one box and leave a gap?

No. The value stays contiguous, as in a text field: one input holds the code, there are no holes,
and a cleared digit does not leave an empty box between others. In React Native the caret stays at
the end, so Backspace removes the last character whichever box was tapped. To change a digit, delete
back to it from the end and retype, or call `ref.current?.clear()` and type the code again. A
per-box caret mode (something like `caret: 'free'`) is not offered, because native selection,
autofill and paste all need one contiguous value. The web adapter also keeps the value contiguous;
there the caret can move, and an edit in the middle shifts the characters after it. This addresses
part of #297; the request for gaps stays open by design.

## How do I accept digits only? Or letters?

Digits only is the default (`charset="numeric"`), with the number pad. Other codes:
`charset="alphanumeric"`, `"alphabetic"`, `"any"`, or a `RegExp` that tests one character, for
example `/[0-9A-F]/` for hexadecimal. `casing="upper"` turns letters into capitals. The filter
applies to typing, paste, autofill and values you set. The deprecated v7 default export accepts
any character, as v7 did.

## Can I use my own cell or container component?

Yes. RN: `renderCell` replaces the content of each cell, `renderSeparator` fills the space between
groups, and `cellProps` passes props to each cell's `View`. For a completely different layout, the
[`useOtpInput`](react-native/headless-hook.md) hook gives you the state and the hidden input's
props. Web: `render`, `renderSeparator`, `renderCaret`, or the [`useOtp`](react/api.md#useotp)
hook.

## How do I read the code from the SMS automatically?

- iOS: nothing to do. The input has `textContentType="oneTimeCode"`, and iOS suggests codes from
  Messages above the keyboard.
- Android: the input has the `sms-otp` autofill hint; autofill services and keyboards may suggest
  the code. For automatic reading, use the SMS Retriever or SMS User Consent API through a native
  module and pass the text to `ref.current?.setValue(message)`; see the
  [recipes](react-native/autofill-and-clipboard.md#android-sms-retriever-and-sms-user-consent).
- Web: `autocomplete="one-time-code"` is set; iOS Safari and Chrome on Android suggest codes. See
  [SMS and autofill](recipes/sms-and-autofill.md) for the WebOTP API.

## Does it work with Expo?

Yes, including Expo Go: the package has no native code. `npx expo install react-native-otp-inputs`
or your package manager both work. For clipboard autofill in Expo Go, use `expo-clipboard`. The
Android SMS modules need a development build. See
[getting started](react-native/getting-started.md#install).

## Paste does not work. Why?

Long-press anywhere on the row: the hidden input covers it and shows the system Paste menu. If it
does not appear, something covers the input or a style hides it; see
[troubleshooting](react-native/troubleshooting.md#taps-on-the-cells-do-nothing-or-the-paste-menu-does-not-appear).
Pasted text is filtered by `charset`, so letters pasted into a numeric code are dropped, and text
that holds no code and does not fit the empty cells changes nothing. In v7, paste used the first N
characters and failed on Android; v8 extracts the code from any text.

## How do I hide the code, like a password?

`mask` is visual: it shows `•` (or `mask="*"` for another glyph) in filled cells and hides the code
from people looking at the screen. The keyboard's typing echo and screen readers can still speak
the characters. With `secureTextEntry` (React Native) or `type="password"` (web), the characters
are protected from them too, at a cost:

- RN: `textInputProps={{ secureTextEntry: true }}` is an opt-in. It can bring up password autofill
  instead of one-time codes and clears a half-entered code when the field is focused again on iOS.
  See [RN accessibility](react-native/accessibility.md#masked-codes).
- Web: `type="password"` makes browsers offer to save the code as a password. See the
  [web API](react/api.md).

## When does `onComplete` fire?

Right after `onChange`, every time the value becomes a **different** complete code: the last
character typed, a code pasted or autofilled, `ref.setValue(...)`, or a correction of a complete
code. Not for `defaultValue`, not for your own changes to a controlled `value`, and not when the
same complete code is entered again without changing. RN can also blur the input then
(`blurOnComplete`); the web can submit the form (`autoSubmit`). See
[callbacks](core/concepts.md#callbacks-onchange-and-oncomplete).

With a controlled `value`, `onChange` fires at once and `onComplete` waits for the next render's
`value`. It fires once if your state holds the complete code, as is or normalised (upper-cased,
spaces removed; `onComplete` then receives your value), and not if your state kept its previous
value or holds an incomplete one. Set the state synchronously inside `onChange`, transforming there
if you need to; for case alone, the `casing` option needs no controlled parent. If the state
updates later (a transition, a timer, an asynchronous store), the edit is reverted on screen first
and `onComplete` can be lost: leave such inputs uncontrolled and call `ref.setValue()` when your
data is ready. If a complete code that your state rejected is followed by another complete code, a
normalised value fires nothing and only the exact code does, until your state reports a value
other than the one it held before; use `casing` there. See
[RN forms](react-native/forms-and-validation.md#controlled-or-imperative).

## Can I have several code inputs on one screen?

Yes. Each instance has its own state; nothing is shared. Give each one its own `testID` (RN) or
`name` and `id` (web). Only the focused field receives autofill suggestions. To move to the next
field when one is complete, focus it from `onComplete`:

```tsx
import { useRef } from 'react';
import { View } from 'react-native';
import { OtpInput, type OtpInputRef } from 'react-native-otp-inputs';

export function TwoCodes() {
  const second = useRef<OtpInputRef>(null);
  return (
    <View style={{ gap: 16 }}>
      <OtpInput length={6} testID="email-code" onComplete={() => second.current?.focus()} />
      <OtpInput ref={second} length={6} testID="sms-code" />
    </View>
  );
}
```

## Does it work on the web?

Use [`@r5n/otp-react`](react/getting-started.md) for React DOM; it is built for browsers (paste
events, form fields, `autocomplete`, server rendering). `react-native-otp-inputs` is not tested
on React Native Web. Other frameworks use [`@r5n/otp-core`](core/overview.md) and a
[recipe](recipes/README.md).

## Should I `import` or `require` the packages?

Import, do not `require`, in a bundler app that mixes both. Each package ships an ES module build
and a CommonJS build (for Jest and Node). Metro with package exports enabled (the default since
React Native 0.79, so on every supported version) bundles both builds of `react-native-otp-inputs` and `@r5n/otp-core` when the
app imports the package in one file and requires it in another: a larger bundle and two copies of
the module state. Jest, which uses `require`, is fine.

## Vite warns about a `"use client"` directive. Is that a problem?

No. `@r5n/otp-react` starts with `'use client'` so that the React Server Components frameworks
(Next.js App Router) treat it as a client component. A client-only build has no use for the
directive, so the bundler drops it and says so: Vite 8 prints `[MODULE_LEVEL_DIRECTIVE] The
semantics of the module level directive "use client" ... may not be preserved`, and older Vite
versions print `Module level directives cause errors when bundled, "use client" ... was ignored`.
The warning is harmless and needs no change.

## Where did the v7 props go?

The default export still accepts them, deprecated. The
[migration guide](migration/v7-to-v8.md#prop-by-prop) maps every v7 prop to v8.
