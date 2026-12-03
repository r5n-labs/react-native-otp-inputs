# Autofill, paste, SMS and clipboard (React Native)

> Every snippet on this page is type-checked against the packed package and the library versions
> named in it (2026-12-02). The behaviour of the component is covered by its tests, which run on a
> `react-native` test double. Typing,
> paste and clipboard autofill were smoke-tested on the iOS Simulator (iOS 27.1) and on an Android
> emulator (API 35, Pixel 7, Gboard), both in Expo Go (debug builds). Real SMS autofill, physical
> devices, Samsung Keyboard, SwiftKey and autofill services were **not** verified; what this page
> says about them comes from React Native's and the platforms' sources and documentation, listed
> in the [platform notes](../platform-notes/react-native.md).

A code can reach the input in six ways. The first four need no code at all.

| Path                                    | Platform     | Arrives as                            | You do                                         |
| --------------------------------------- | ------------ | ------------------------------------- | ---------------------------------------------- |
| Typing                                  | both         | one change per character              | nothing                                        |
| QuickType "From Messages" suggestion    | iOS 12+      | one change with the whole code        | nothing (`autoComplete="auto"` is the default) |
| Autofill service or keyboard suggestion | Android 8+   | one change with the whole code        | nothing                                        |
| Long-press Paste                        | both         | one change with the pasted text       | nothing                                        |
| SMS Retriever or SMS User Consent API   | Android      | a string from a native module         | call `ref.current?.setValue(...)`              |
| Clipboard autofill                      | both, opt-in | a string from your clipboard provider | pass `clipboardAutofill`                       |

Whatever the path, the core controller decides what the text means: a whole code replaces the
value (also when it lands after digits already typed, or twice in a row), surrounding words and
separators are dropped ("Your code is 123-456." becomes `123456`), and `onChange` and `onComplete`
fire once. Text that holds no code and does not fit the empty cells is rejected, so noise never
becomes a complete code. The extraction rules are in
[`extractCode`](../core/concepts.md#extractcode-find-a-code-in-free-text).

## iOS: one-time-code suggestions

The hidden input has `textContentType="oneTimeCode"`. When a code arrives in Messages, iOS offers
it above the keyboard while the field is focused; one tap inserts it.

- It works only on a device that receives the SMS. The Simulator receives no SMS, so the
  suggestion does not appear there.
- iOS needs a real, focused system text field: a custom keypad cannot be autofilled. The hidden
  input is a real `TextInput`, kept slightly visible (`opacity: 0.02`) because iOS ignores views
  below `0.01` for touches.
- **Domain-bound codes** (iOS 14 and later): when the SMS ends with a line such as
  `@example.com #123456`, iOS offers the code only in apps associated with that domain. Plain
  codes keep working. Ask your backend to use the format; nothing changes in the component.
- The suggestion inserts the whole code at once. No `maxLength` is set on the hidden input, so iOS
  cannot truncate it.

To turn suggestions off, for example for a code that is not sent by SMS, pass
`autoComplete="off"`.

## Android: autofill hints and keyboards

The hidden input has `autoComplete="one-time-code"`, which React Native maps to Android's
`sms-otp` autofill hint (API 26 and later). Whether a code is offered depends on the user's
autofill service and keyboard (Google's SMS code autofill, a password manager, Gboard's or Samsung
Keyboard's own suggestions), and on their settings. The input stays "visible to the user" for
Android (`opacity: 0.02`, full row size), which autofill and TalkBack require.

On the Android emulator with Gboard, typing, long-press Paste and Gboard's clipboard chip (a recent
copy offered above the keyboard) each filled the code once, also over a partly typed code. An SMS
arrived, but Gboard offered no code suggestion: the emulator had no network or Google account, so
SMS autofill stays unverified. If you test on devices, please report what you see with Gboard,
Samsung Keyboard and SwiftKey through the
[bug report form](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose).

## Paste

A long press anywhere on the row opens the system menu with Paste (and AutoFill on iOS 17 and
later). Pasted text goes through the same path as autofill:

| Before                  | Pasted                    | After                |
| ----------------------- | ------------------------- | -------------------- |
| empty                   | `Your code is 123-456.`   | `123456`             |
| `12` (caret at the end) | `123456`                  | `123456`             |
| `123456`                | Select All, then `654321` | `654321`             |
| `12`                    | `34`                      | `1234`               |
| empty                   | `12ab34` (numeric code)   | `1234`, not complete |
| empty                   | `abcdef` (numeric code)   | empty, no `onChange` |

A pasted whole code replaces what was there; a shorter fragment is appended. The caret always
stays at the end of the value, whichever cell was pressed. On iOS the menu opens at the left end of
the row, where the hidden text is, rather than under the finger. A double-tap selects the whole
code, as in any text field, and the next key or paste replaces it.

## Android SMS Retriever and SMS User Consent

Android apps can receive the SMS text directly through Google Play services. The package bundles
no native module for this (that would rule out Expo Go); pick one of these maintained community
modules and hand the text to `ref.current?.setValue()`. `setValue` searches the text for the code
and fires `onChange` and `onComplete`, as if the user had typed it.

Both modules below are native: they need a development build in Expo, and they do nothing on iOS.
They were checked against their published type declarations, not run on a device.

### SMS Retriever with `react-native-otp-verify`

The [SMS Retriever API](https://developer.android.com/identity/sms-retriever) needs no permission
and no user prompt, but the SMS must contain your app's 11-character hash
([message format](https://developers.google.com/identity/sms-retriever/verify)), which the
module's `getHash()` returns. The module calls the listener with the whole message, or with the string
`'Timeout Error.'` after five minutes.

```tsx
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { OtpInput, type OtpInputRef } from '@r5n/otp-react-native';
import { removeListener, startOtpListener } from 'react-native-otp-verify';
import { verifyCode } from './api';

export function SmsRetrieverCode() {
  const ref = useRef<OtpInputRef>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    startOtpListener((message) => {
      // The whole message: setValue finds the code, and ignores 'Timeout Error.'.
      if (active) ref.current?.setValue(message);
    });
    return () => {
      active = false;
      removeListener();
    };
  }, []);

  return <OtpInput ref={ref} length={6} autoFocus onComplete={verifyCode} />;
}
```

Tested types: `react-native-otp-verify` 1.2.0. No filter is needed: `setValue` ignores text that
is neither a code nor a bare partial code, so `'Timeout Error.'` (or any other message without a
code) leaves the field as it is and fires no callback.

### SMS User Consent with `@eabdullazyanov/react-native-sms-user-consent`

The [SMS User Consent API](https://developers.google.com/identity/sms-retriever/user-consent/overview)
needs no app hash; Android shows a system sheet asking the user to share one message. The hook
returns the code it found (6 digits by default), or `''`, and always `''` on iOS.

```tsx
import { useSmsUserConsent } from '@eabdullazyanov/react-native-sms-user-consent';
import { useEffect, useRef } from 'react';
import { OtpInput, type OtpInputRef } from '@r5n/otp-react-native';
import { verifyCode } from './api';

export function SmsConsentCode() {
  const ref = useRef<OtpInputRef>(null);
  const received = useSmsUserConsent(6);

  useEffect(() => {
    if (received !== '') ref.current?.setValue(received);
  }, [received]);

  return <OtpInput ref={ref} length={6} autoFocus onComplete={verifyCode} />;
}
```

Tested types: `@eabdullazyanov/react-native-sms-user-consent` 1.3.0. To parse the whole message
yourself, use its `startSmsHandling((event) => ...)` and pass `event?.sms` to `setValue`.

### Controlled inputs

With a controlled `value`, setting the state from the SMS hook is silent: no `onChange`, no
`onComplete`. Either call `ref.current?.setValue(code)` as above (the parent then receives the code
through `onChange`, and `onComplete` fires once the parent accepts it), or set the state and call
your verification yourself.

## Clipboard autofill

**Off by default.** Without `clipboardAutofill` the package never reads the clipboard, schedules no
timer and needs no clipboard module. v7 polled the clipboard every second by default, which filled
in stale codes (#259), showed paste banners on iOS 14 (#250) and crashed when the clipboard module
was missing (#269). Long-press Paste and the platform suggestions above cover most users without
it.

When you enable it, the component fills in a code that the user copied, typically in Messages or
an email, and then switched back. It is most useful on Android and for codes copied inside your
own app:

- **Android emulator (API 35):** a code copied in another app was filled in on return to the app.
  A code copied with the SMS notification's "Copy code" action while the field stayed focused was
  picked up in Expo Go only after the field was tapped again (see the notification shade below).
- **iOS Simulator (iOS 27.1):** text copied in another app could not be read from code at all (an
  empty string, no "Allow Paste" prompt), while long-press Paste of the same text worked; whether
  devices behave the same is not yet known. On iOS, long-press Paste and the keyboard's AutoFill
  suggestion are the dependable paths.

How it works:

1. **Baseline.** When autofill starts (on mount, or when you turn it on), the component reads the
   clipboard once and ignores what it finds (an empty answer counts too, see
   [an old code still fills in](#an-old-code-still-fills-in)). The previous code that is still on
   the clipboard is therefore never filled in. StrictMode and a screen hidden and shown again by `<Activity>` keep
   the baseline and the texts already seen: they do not read again.
2. **When it reads.** On focus, when the app returns to the foreground, on Android also when the
   app window regains focus (see the notification shade below), and every `intervalMs`
   milliseconds if you set it. Only while the input is focused and incomplete, and one read at a
   time. A read on focus, on return to the foreground or on window focus that finds nothing is
   followed by one more read 800 ms later:
   both platforms reported an empty clipboard right after the switch and the text a moment later
   (iOS while the keyboard was appearing; Android on return from another app, where the follow-up
   is what filled the code). Blur cancels it, and it never schedules another: this is not polling.
3. **What it applies.** A clipboard text is considered once. It is applied only if it contains a
   code (`extractCode`), and never again, even after the user edits or clears the value. A text
   found while the value is complete is left for later.
4. **Callbacks.** An applied code fires `onChange` and `onComplete`, like `ref.setValue()`. An
   error thrown by your callback is reported like one thrown in an event handler (the red box in
   development), not as an unhandled promise rejection.
5. **Failures.** A provider that throws or rejects is ignored, with one warning in development:
   `@r5n/otp-react-native: clipboardAutofill could not read the clipboard (...); this check is
   skipped and the next one reads again.` A read that has not settled after 5 seconds (or
   `intervalMs`, if longer) is abandoned with a similar warning, and the next trigger reads again;
   a late answer from it is ignored. A provider without a `getString` function disables the
   feature.
6. **Never written.** The component only reads. `ref.clear()` does not clear the clipboard.

**A code copied from the notification shade.** On Android the library also reads the clipboard when
the app window regains focus (React Native's `AppState` `focus` event), for example when the
notification shade closes. This is implemented and unit-tested but not yet verified on a device:
Expo Go does not deliver that event. If a code copied from the notification does not appear, set
`intervalMs` (for example 1000) as the fallback, or tap the field again; please report results from
a development build.

### An old code still fills in

The baseline is the first read that settles, and an empty answer counts: the package cannot tell an
empty clipboard from one that the system is withholding. Android 10 and later give the clipboard
only to the app that has focus, so a first read made before the app window has focus can come back
empty. A code copied long before is then read at the first focus and applied once (#259). This has
not been run on an Android 10 device.

To make the first read happen when the system allows it, switch autofill on from the first focus
instead of at mount:

```tsx
function CodeInput() {
  const [armed, setArmed] = useState(false);

  return (
    <OtpInput
      length={6}
      onFocus={() => setArmed(true)}
      clipboardAutofill={armed ? Clipboard : false}
    />
  );
}
```

The baseline is then taken once the input has focus, and autofill stays on from there. The cost is
that a code copied before the first focus is ignored, as with any baseline. Turning autofill on
takes a new baseline, which the package's tests cover; the effect on an Android 10 device is not
verified.

### With `@react-native-clipboard/clipboard`

The module's default export fits the provider type as it is:

```tsx
import Clipboard from '@react-native-clipboard/clipboard';
import { OtpInput } from '@r5n/otp-react-native';

export function ClipboardCode() {
  return <OtpInput length={6} clipboardAutofill={Clipboard} />;
}
```

On iOS 14 and later, `hasNumber()` checks for a number without reading the clipboard. Using it as
the `hasString` check skips the read when there is no number to find:

```tsx
import Clipboard from '@react-native-clipboard/clipboard';
import { Platform } from 'react-native';
import { OtpInput, type OtpClipboardProvider } from '@r5n/otp-react-native';

const clipboard: OtpClipboardProvider = {
  getString: () => Clipboard.getString(),
  hasString:
    Platform.OS === 'ios'
      ? async () => (await Clipboard.hasNumber()) === true
      : () => Clipboard.hasString(),
};

export function NumberAwareClipboardCode() {
  return <OtpInput length={6} clipboardAutofill={clipboard} />;
}
```

Tested types: `@react-native-clipboard/clipboard` 1.17.2. It is a native module: in Expo, use
`expo-clipboard` instead or a development build.

### With `expo-clipboard`

```tsx
import * as Clipboard from 'expo-clipboard';
import { OtpInput, type OtpClipboardProvider } from '@r5n/otp-react-native';

const clipboard: OtpClipboardProvider = {
  getString: () => Clipboard.getStringAsync(),
  hasString: () => Clipboard.hasStringAsync(),
};

export function ExpoClipboardCode() {
  return <OtpInput length={6} clipboardAutofill={clipboard} />;
}
```

Tested types: `expo-clipboard` 58.0.4 (Expo SDK 58), which is included in Expo Go. On iOS 16 and
later, `getStringAsync` returns `''` when the user denies the paste prompt.

### Prompts and notices

Reading the clipboard from code is visible to the user:

| Platform             | What the user sees                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| iOS 14 and 15        | a banner "App pasted from Other App" for each read of content copied in another app            |
| iOS 16 and later     | an "Allow Paste" prompt for each read, unless the user allowed pasting for the app in Settings |
| Android 12 and later | a toast "App pasted from your clipboard"; not repeated for reads of the same content           |

Because of the baseline, the first read happens as soon as autofill starts. On iOS 16 and later
that can show the prompt when the screen opens. Ways to keep prompts rare:

- pass a `hasString` check (both examples above do), so an empty clipboard is never read;
- leave `intervalMs` unset: reads then happen only on focus and on return to the app;
- enable it on Android only: `clipboardAutofill={Platform.OS === 'android' ? Clipboard : false}`;
- on iOS, offer an explicit paste button instead (below).

The prompt and banner behaviour comes from Apple's and Android's documentation; how often they
appear with this component has not been measured on devices. On the iOS Simulator no prompt
appeared at all: text copied inside the app needs none, and text from other apps was returned
empty without one.

### A paste button instead

`expo-clipboard`'s `ClipboardPasteButton` uses the system paste control (iOS 16 and later), which
pastes without a prompt because the user tapped it:

```tsx
import * as Clipboard from 'expo-clipboard';
import { useRef } from 'react';
import { View } from 'react-native';
import { OtpInput, type OtpInputRef } from '@r5n/otp-react-native';

export function PasteButtonCode() {
  const ref = useRef<OtpInputRef>(null);
  return (
    <View style={{ gap: 12 }}>
      <OtpInput ref={ref} length={6} />
      {Clipboard.isPasteButtonAvailable ? (
        <Clipboard.ClipboardPasteButton
          acceptedContentTypes={['plain-text']}
          style={{ width: 120, height: 44 }}
          onPress={(data) => {
            if (data.type === 'text') ref.current?.setValue(data.text);
          }}
        />
      ) : null}
    </View>
  );
}
```

`setValue` extracts the code from whatever text was pasted.
