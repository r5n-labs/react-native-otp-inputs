# React Native platform notes

> **Verification status.** The facts below come from the React Native 0.88.1 and 0.76.9 sources
> (0.76 is below the support floor, 0.86; the 0.86 sources were not read separately), the Android
> Open Source Project, and Apple's and Google's documentation, read on 2026-12-02. The component's
> behaviour is covered by `bun test` on a `react-native` test double, run with React Native 0.86.3
> (React 19.2.9) and 0.88.1 (React 19.3.0) types; the double has no native layer, so none of the
> native behaviour below is exercised by it. It was smoke-tested on the iOS Simulator (iOS 27.1) and on an Android emulator
> (API 35, Pixel 7), both in Expo Go (debug builds), and in unit tests. Not verified: release
> builds, physical devices, Samsung Keyboard/SwiftKey, hardware keyboards, TalkBack gestures and
> focus order, TalkBack speech inside a secure field (inconclusive; the field text shows only
> bullets), VoiceOver, real SMS autofill, API levels other than 35, and the clipboard read on the
> `AppState` `focus` event outside Expo Go. The code behind the central
> claim (one invisible input takes taps anywhere on the row, keeps the caret at the end, shows
> Paste on an empty field, applies each paste once) held up on both;
> [what the iOS Simulator showed](#what-the-ios-simulator-showed) and
> [what the Android emulator showed](#what-the-android-emulator-showed) list the details. If you can
> check an item from the [device checklist](#device-checklist), please report the result through
> the [bug report form](https://github.com/r5n-labs/react-native-otp-inputs/issues/new/choose),
> including your keyboard app.

## The hidden input

`OtpInput` renders the cells, then one `TextInput` on top of them with this style:

```ts
// illustrative: the component's functional style
const HIDDEN_INPUT_STYLE = {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  opacity: 0.02,
  color: 'transparent',
  backgroundColor: 'transparent',
  fontSize: 1,
  includeFontPadding: false,
};
```

Why each choice:

| Choice                                        | Reason                                                                                                                                                                                                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendered last, covering the row               | Every tap and long press on the row lands on the native field, which focuses itself and opens the system Paste and AutoFill menu. No `Pressable` is needed (#306).                                                                                                    |
| `opacity: 0.02`                               | iOS ignores views with an alpha below 0.01 for touches (UIKit hit testing; React Native's Fabric view does the same). Android considers a view with alpha 0 "not visible to the user": no autofill session starts and TalkBack skips it. 0.02 clears both thresholds. |
| Transparent `color`, `fontSize: 1`            | The text stays invisible at that opacity, and taps land after the tiny text, which keeps the caret at the end.                                                                                                                                                        |
| Literal absolute insets                       | `StyleSheet.absoluteFillObject` no longer exists in React Native 0.88; literal values work on every supported version.                                                                                                                                                |
| No font family, line height or letter spacing | Fewer attribute differences between JavaScript and the native field, which are one trigger of React Native bug [#58904](#lost-keystrokes-on-ios).                                                                                                                     |

Props the component never sets, and why:

| Prop                                    | Problem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxLength`                             | Both platforms truncate or reject pasted and autofilled text natively, before JavaScript sees it. The core controller limits the length instead.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `caretHidden`                           | On Android it disables the insertion controller, so an empty field has no long-press Paste. The caret is hidden with transparent colours instead.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `contextMenuHidden`                     | Removes Paste and AutoFill from the long-press menu on both platforms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `secureTextEntry`                       | Turns the field into a password field. iOS can offer Strong Password and Keychain AutoFill instead of one-time codes, and clears a secure field when typing resumes after a refocus (React Native then reports no `onChange('')`, because it compares secure text differently). Android switches to a password input type, which keyboards and SMS code autofill treat as a password. `mask` only changes the cells; `secureTextEntry` stays available through `textInputProps` as an opt-in. The deprecated default export sets it on Android when its own `secureTextEntry` is passed, as v7.4.0 did. |
| `selectTextOnFocus`, `clearTextOnFocus` | Fight the caret-at-the-end model and select or erase the code on every tap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| controlled `selection`                  | Races fast typing. The component follows the native selection and moves a stray caret back to the end with `setSelection`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `inputMode`                             | It overrides `keyboardType`, which the component derives from `charset` and lets you set.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `pointerEvents`                         | The input must receive touches.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

All of them except `secureTextEntry` are also dropped from `textInputProps`, with a development
warning, together with the props the component controls (`value`, `defaultValue`, `selection`,
`editable`, `readOnly`). The full list of props the component sets is in the
[API reference](../react-native/api.md#hidden-input).

### Accessibility value

React Native passes `accessibilityValue` on differently per platform, so the component sets it
differently:

- iOS: the value overrides the field's own value for VoiceOver (`RCTTextInputComponentView`), so it
  holds the spaced characters and the progress, or the progress only with `mask`.
- Android: React Native appends the value text to the view's `contentDescription`
  (`BaseViewManager`), which TalkBack reads with the field's text. Progress there would be read
  twice and rewrite the description on every keystroke, so only the error text is set.

Neither hides the characters a keyboard echoes or that TalkBack reads from the field's text; see
[masked codes](../react-native/accessibility.md#masked-codes).

## Autofill

### iOS

- The field has `textContentType="oneTimeCode"` (iOS 12 and later). iOS detects codes in incoming
  messages and offers them in the QuickType bar of the focused field. Apple:
  [`UITextContentType.oneTimeCode`](https://developer.apple.com/documentation/uikit/uitextcontenttype/onetimecode).
- AutoFill needs a real system text field; a custom keypad cannot be filled. The hidden input is a
  real `UITextField`.
- **Domain-bound codes** (iOS 14 and later): when the last line of the SMS is
  `@example.com #123456`, iOS offers the code only in apps associated with `example.com`. Apple:
  [Enabling AutoFill for domain-bound SMS codes](https://developer.apple.com/documentation/security/enabling-autofill-for-domain-bound-sms-codes).
- The suggestion is inserted as one text change. Inserted after characters already typed, it
  arrives as, for example, `12` + `123456` = `12123456`, which the core controller resolves to
  `123456`.

### Android

- `autoComplete="one-time-code"` is mapped by React Native to the `sms-otp` autofill hint
  (Android 8, API 26, and later).
- Whether a code is offered depends on the user's autofill service (Google's, or a password
  manager) and, from Android 11, on the keyboard's inline suggestions.
- The autofill session only starts for a view that is visible to the user, hence the opacity
  above.
- Android may draw its `autofilledHighlight` over an autofilled field. With the input at
  `opacity: 0.02`, the tint should be practically invisible. Only the app theme can change it.
- The [SMS Retriever API](https://developer.android.com/identity/sms-retriever) and the
  [SMS User Consent API](https://developers.google.com/identity/sms-retriever/user-consent/overview)
  deliver the message to the app without a keyboard. They need a native module; see the
  [recipes](../react-native/autofill-and-clipboard.md#android-sms-retriever-and-sms-user-consent).

## Clipboard

| Platform             | Reading the clipboard from code                                                                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS 14 and 15        | A banner "App pasted from Other App" for content copied in another app. Checks such as `hasStrings` and pattern detection (`hasNumber` in `@react-native-clipboard/clipboard`) show nothing. |
| iOS 16 and later     | An "Allow Paste" prompt unless the user allowed pasting for the app. The system paste control (`ClipboardPasteButton` in `expo-clipboard`) pastes without it.                                |
| Android 10 and later | Only the focused foreground app (or the keyboard) can read the clipboard.                                                                                                                    |
| Android 12 and later | A toast "App pasted from your clipboard", not repeated for the same source app or for metadata checks.                                                                                       |

This is why clipboard autofill is opt-in, reads on focus and on return to the foreground rather
than on a timer, and takes a baseline when it starts. Rules and recipes:
[clipboard autofill](../react-native/autofill-and-clipboard.md#clipboard-autofill).

## Open React Native bugs

### Lost keystrokes on iOS

[react/react-native#58904](https://github.com/react/react-native/issues/58904), open: on the New
Architecture, typing fast into an empty field can drop the second key. When the native state
comes back from JavaScript, the field compares text attributes (paragraph style, line height,
letter spacing, Dynamic Type), finds a difference, rewrites its text while focused, and UIKit
drops the key queued behind that write. A controlled `value` that JavaScript changes (removing a
rejected character, upper-casing) has the same effect. Proposed fixes:
[#59197](https://github.com/react/react-native/pull/59197) and
[#59198](https://github.com/react/react-native/pull/59198), open at the time of writing; the
report says React Native 0.88.0 is affected.

Mitigation in the component: no font or spacing styles on the hidden input,
`allowFontScaling={false}`, and no write-back while every character is accepted. In a debug build
(Expo Go, React Native 0.88.1) on the iOS 27.1 Simulator, bursts of six keys about 33 ms apart lost
nothing, also with a controlled parent that removed characters and with upper-casing. The bug is
reported mostly for release builds, which were not tested, and it is still open in 0.88; whether
the mitigation avoids it on a device is not known.

### Duplicated text on Android

[react/react-native#23578](https://github.com/react/react-native/issues/23578), open since 2019:
changing the text in the change callback while the keyboard composes a word can duplicate text.
The component keeps composition off (`autoCorrect={false}`, `spellCheck={false}`, the number pad
for digits, `autoCapitalize="characters"` with `casing: 'upper'`). For alphanumeric codes,
`textInputProps={{ keyboardType: 'visible-password' }}` on Android also disables composition; its
effect on autofill is unverified.

## Architectures and versions

- React Native made the New Architecture the default in 0.76, and 0.82 and later run only the New
  Architecture. The component uses only React Native's own components and APIs (`View`, `Text`,
  `TextInput`, `StyleSheet`, `AccessibilityInfo`, `AppState`, `I18nManager`, `Keyboard`,
  `Platform`), so it does not depend on the architecture.
- Everything the component needs exists in React Native 0.86, the support floor: the package's own
  type check compiles against the real React Native types of 0.86 and of the latest release.
- `TextInput.setSelection` (used to keep the caret at the end) is called only when present; the
  `TextInput` mock of React Native's Jest preset does not have it.
- React Native's Jest setup also mocks `focus()`, so `autoFocus` cannot be observed in Jest.
- `AccessibilityInfo.announceForAccessibilityWithOptions` (used with `queue: true`) exists on every
  supported version, and the component always calls it.
- The package ships ES modules for Metro and a CommonJS build that Jest loads through the `require`
  export condition, so no `transformIgnorePatterns` entry is needed.

## React Native Web

`OtpInput` is not tested on React Native Web. For the web, use
[`@r5n/otp-react`](../react/getting-started.md), which is built for the DOM: it handles paste
events, `autocomplete="one-time-code"`, `inputmode` and form submission there. In a project shared
between native and web, pick the component per platform with a `.web.tsx` file.

## What the iOS Simulator showed

A smoke test on 2026-12-02 ran the packed package in Expo Go (SDK 58, React Native 0.88.1, New
Architecture, debug JavaScript) on an iOS 27.1 simulator, driven by Maestro.

Held up: taps anywhere on the row (also beside the cells, and in `direction="rtl"`) focus the
field; the caret stays at the end; letters typed into a numeric code are dropped; a long press on
an empty field shows Paste and AutoFill; each paste ("Your code is 482193. Do not share it",
`123 456`, a code over a partial or complete one) applies once and fires `onComplete` once; a long
noisy text is rejected; controlled parents that filter, freeze or reset the value; the v7 wrapper;
`mask`; codes of 8 and 10 cells at the default text size; nothing of the hidden field shows while
typing, in light or dark mode.

Platform behaviour to know about:

- **Double-tap selects the whole code**, as in any text field, and the next key replaces it. Tap
  once to place the caret at the end and edit with Backspace.
- **A Done button above the number pad.** The hidden input sets `enterKeyHint: 'done'`, so iOS shows
  a floating Done button over the number pad, which has no return key; tapping it closes the
  keyboard. It is the only way to dismiss a number pad, so it is on by default; change it with
  `textInputProps={{ enterKeyHint: 'next' }}` (or another value).
- **The edit menu opens at the left end of the row**, where the hidden text and its caret are, not
  under the finger.
- **The cells are hidden from the accessibility tree**, so end-to-end tools see only the input,
  with its label and value (`4 8 2 1 9 3, 6 of 6 entered`); see
  [end-to-end tests](../react-native/testing.md#end-to-end-tests).
- **Clipboard autofill:** text copied inside the app was filled in on focus and on return to the
  foreground, and the text present at mount was never applied. Text copied in another app was not
  readable from code (an empty string, no "Allow Paste" prompt), while long-press Paste of the same
  text worked. With the `expo-clipboard` wiring, `hasStringAsync` reported no text at focus, while
  the keyboard was appearing, and text a second later. Since then, a read at focus or on return to
  the foreground that finds nothing is followed by one more read 800 ms later; that change was not
  re-run on the simulator.
- **Large text:** at the largest accessibility text size, 6 cells stayed readable, while 8 cells
  clipped their digits and 10 were unreadable. The cell text now shrinks to fit its cell
  (`adjustsFontSizeToFit`); not re-run on the simulator.
- **Dark mode:** the default digits were black on a dark background. The built-in text colour now
  follows the colour scheme (dark text in light mode, white in dark mode); not re-run on the
  simulator. See [styling](../react-native/styling.md#theming-and-dark-mode) for apps with their own theme.
- With a range selected, faint selection handles can show at the left edge of the first cell.

Not run: VoiceOver (only the accessibility tree was read), "From Messages" suggestions (the
simulator receives no SMS), hardware keyboards and IMEs, rotation, iPad and release builds.

## What the Android emulator showed

A second smoke test on 2026-12-02 ran the packed package in Expo Go (SDK 58, React Native 0.88.1,
New Architecture, debug JavaScript) on an Android 15 (API 35) Pixel 7 emulator with Gboard and
TalkBack. The emulator had no network or Google account.

Held up: taps anywhere on the row focus the field, and the keyboard stays up after focus (#304);
the caret stays at the end; Backspace removes the last character; bursts of keys about 17 ms apart
lost nothing; letters on a numeric code are dropped; Paste shows on an empty field; each paste
(an SMS text, `123 456`, over a partial code, #302) and Gboard's clipboard chip applies once and
fires `onComplete` once; a long noisy text is rejected; a controlled parent that filters, freezes
or resets the value; Back, background and rotation keep the value and focus (no full-screen
editor in landscape); dark mode (white digits); 1.3x and 2x font scale with 6, 8 and 10 cells (10
cells shrink their digits and stay legible); `direction="rtl"`; the v7 wrapper; `ref.input`.
Accessibility: the input is the only accessible element, its description stays "One-time code, 6
digits" while typing and gains ", Incorrect code" with `error`, and TalkBack spoke "Editing,
One-time code, 6 digits, Edit box" on focus, each typed digit, "Code complete" and "6 deleted".

Platform behaviour to know about:

- **Select all, then a key, replaces the code**, as on iOS. Android shows no selection handles;
  the cells show the selected range.
- **Gboard may show a prediction bar on alphanumeric codes** even though the field sets
  `autoCorrect={false}` and `spellCheck={false}`. Tapping a suggestion did not corrupt the value.
  See [troubleshooting](../react-native/troubleshooting.md#gboard-shows-word-suggestions-on-an-alphanumeric-code).
- **The floating text toolbar opens at the left end of the row**, as the iOS edit menu does.
- **`mask` is visual**: the field's text is the real code in the accessibility tree, and TalkBack
  speaks each typed digit. See [masked codes](../react-native/accessibility.md#masked-codes).
- **Cell test IDs:** Android tools that query by resource ID (`uiautomator`) find
  `otp-cell-0` and the other cell IDs; tools that use the accessibility tree do not, as on iOS.
- **Clipboard autofill:** a code copied in another app was filled in on return to the app; the
  first read reported no text and the 800 ms follow-up found it. A code copied from the SMS
  notification while the field stayed focused was picked up only after the field was tapped again.
  On Android the library also reads the clipboard when the app window regains focus (React
  Native's `AppState` `focus` event), for example when the notification shade closes. This is
  implemented and unit-tested but not yet verified on a device: Expo Go does not deliver that event.
  If a code copied from the notification does not appear, set `intervalMs` (for example 1000) as the
  fallback, or tap the field again; please report results from a development build.
- The v7 wrapper's `secureTextEntry` is a real secure field on Android (checked in a follow-up
  run): a password variation of the number class, the number pad instead of the phone pad, bullets
  only in the accessibility text, and Paste as the only menu item. Typing, Backspace, paste and
  completion work. What TalkBack speaks inside it could not be captured. See the
  [migration guide](../migration/v7-to-v8.md#things-that-look-different-after-upgrading).
- A controlled parent that upper-cases the value got exactly one `onComplete` with its value,
  typing slowly, in a burst or pasting; a parent that kept its old value got none.

Not verified: release builds, physical devices, Samsung Keyboard and SwiftKey, hardware keyboards
and IME languages, TalkBack gestures (double-tap, swipe navigation) and focus order, TalkBack speech
inside the wrapper's secure field (inconclusive; the field's text shows only bullets), the `focus`
event trigger outside Expo Go, real SMS autofill, API levels other than 35, tablets and foldables,
and the wrapper's `isRTL` in a right-to-left app.

## Device checklist

The checks that the unit tests cannot cover. iOS checks need a device for SMS suggestions; the
Simulator receives no SMS. Items marked "simulator" or "emulator" held up in the smoke tests above
and still need a physical device.

**iOS**

- [ ] Tapping any cell focuses the field; long-pressing an empty row shows Paste (and AutoFill)
      (simulator).
- [ ] The keyboard stays up after focus and between digits (#304).
- [ ] Pasting "Your code is 123-456." fills `123456` and fires `onComplete` once (simulator).
- [ ] A tap on the first cell of a partly filled code leaves the caret at the end; Backspace
      removes the last character (simulator).
- [ ] The "From Messages" suggestion appears and fills the code in one step, also after digits
      were typed.
- [ ] Typing six digits quickly on a release build keeps every digit (#58904).
- [ ] With `clipboardAutofill`, "Allow Paste" appears at most once per read; the old code is not
      filled in; a code copied in another app is read (it was not on the simulator).
- [ ] VoiceOver: one stop on the field, label and progress read, completion and errors announced
      once, after the echo of the last typed digit.
- [ ] VoiceOver with `mask`: what the typing echo speaks for each digit.
- [ ] The largest Dynamic Type sizes (200%) do not clip the cells of a 6-digit code; note how many
      cells fit a 375 pt screen.
- [ ] `autoFocus` opens the keyboard on a screen pushed by a native stack navigator.
- [ ] With `I18nManager.forceRTL(true)`: the default row stays left to right; `direction="rtl"`
      puts the first character on the right and highlights the right cell.

**Android**

- [ ] The `sms-otp` autofill or keyboard suggestion appears and fills the code in one step.
- [ ] Tapping the row opens the keyboard, and it stays up after focus and between digits (#304)
      (emulator).
- [ ] Long-pressing an empty row shows Paste (emulator).
- [ ] After closing the keyboard with Back, tapping the row opens it again (emulator).
- [ ] Landscape: no full-screen editor shows the raw code (emulator).
- [ ] The autofill highlight does not visibly cover the cells.
- [ ] Samsung Keyboard and SwiftKey: typing, Backspace and `casing="upper"` do not duplicate
      characters (#23578) (Gboard: emulator).
- [ ] TalkBack reads the field once with its label and skips the cells; with `error`, it reads
      the error text once, not on every keystroke (emulator, explore by touch); swipe navigation
      and focus order.
- [ ] In a development build (not Expo Go), a code copied from the SMS notification is filled in
      when the shade closes.
- [ ] Android 12 and later: the clipboard toast appears at most once per copied code.
- [ ] A release build on API levels other than 35.

**Both**

- [ ] A seventh digit typed into a six-digit code is dropped without flicker.
- [ ] The layout is the same on React Native 0.86 and 0.88.
