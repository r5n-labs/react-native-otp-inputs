# Accessibility (React Native)

> The behaviour below is what the component sets, checked in its tests (`bun test` on a `react-native`
> test double, which has no screen reader). On the iOS Simulator
> (iOS 27.1) and an Android emulator (API 35, Pixel 7), both in Expo Go, the accessibility tree
> showed one field with the label and value described here and no cells. On the emulator, TalkBack
> spoke the label on focus ("Editing, One-time code, 6 digits, Edit box"), each typed digit,
> "Code complete" and "6 deleted", and the description did not change per keystroke. VoiceOver,
> TalkBack's gestures and focus order, and what TalkBack speaks inside a secure field (inconclusive;
> the field text shows only bullets) were **not** verified; please report what you hear.

## One element, not N

Screen readers see one text field, the hidden `TextInput`. The cells are hidden from VoiceOver and
TalkBack (`accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"`), so the
user does not have to swipe through six boxes, and the keyboard, paste menu and autofill work as on
any text field. v7 had one focusable input per digit, labelled with its test ID ("otpInput-0").

| What             | Value                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Label            | `accessibilityLabel`, default "One-time code, 6 digits" ("letters" for `'alphabetic'`, "characters" for other sets) |
| Hint             | `accessibilityHint`, none by default                                                                                |
| Value on iOS     | the characters, spaced so they are read one by one, then the progress: "1 2 3, 3 of 6 entered"                      |
| ... with `mask`  | progress only: "3 of 6 entered"                                                                                     |
| ... with `error` | prefixed: "Incorrect code, 1 2 3, 3 of 6 entered"                                                                   |
| Value on Android | none, or the error text ("Incorrect code") while `error` is on                                                      |
| State            | `disabled` while `disabled` is set                                                                                  |
| Role             | none set: the native field reports itself as a text field                                                           |

The platforms differ because of how React Native passes the value on. VoiceOver reads
`accessibilityValue` instead of the field's own text, so iOS gets the spaced characters and the
progress. On Android, React Native appends the value text to the field's content description, which
TalkBack reads together with the field's text; progress there would be read twice and rewritten on
every keystroke, so only the error is added.

End-to-end tools that query the accessibility tree (Maestro, XCUITest, Detox matchers by label)
see the same single field. On the iOS Simulator they found the input as
`One-time code, 6 digits` with the value `4 8 2 1 9 3, 6 of 6 entered`, and no cells, so assert
that value rather than cell text; see [end-to-end tests](testing.md#end-to-end-tests).

## Announcements

| Event                                      | Announced (default) | Change it with                |
| ------------------------------------------ | ------------------- | ----------------------------- |
| every `onComplete`                         | "Code complete"     | `accessibilityTexts.complete` |
| `error` turns on (not already on at mount) | "Incorrect code"    | `accessibilityTexts.error`    |

Pass `false` to turn an announcement off. Keystrokes are not announced: screen readers already
echo typed characters. Announcements use `AccessibilityInfo.announceForAccessibilityWithOptions`
with `queue: true`, so on iOS they wait for the echo of the last typed character instead of cutting
it off (the option has no effect on Android).

Only a change of `error` from `false` to `true` is announced. Turn `error` off when the user edits
the code (in `onChange`), so that a second wrong code is announced as well.

React Native has no "invalid" state for text fields, so the error is carried by the value text and
the announcement. If you show an error message, render it as text near the field; on Android add
`accessibilityLiveRegion="polite"` so TalkBack reads it when it appears.

## Localising

```tsx
import { OtpInput } from 'react-native-otp-inputs';

export function PolishCode({ error }: { error: boolean }) {
  return (
    <OtpInput
      length={6}
      error={error}
      accessibilityLabel="Kod weryfikacyjny, 6 cyfr"
      accessibilityHint="Kod wysłaliśmy SMS-em"
      accessibilityTexts={{
        complete: 'Kod wpisany',
        error: 'Nieprawidłowy kod',
        progress: (filled, length) => `wpisano ${filled} z ${length}`,
      }}
    />
  );
}
```

## Masked codes

`mask` is visual: it shows `•` (or your glyph, `''` means not masked) in the cells and hides the
code from people looking at the screen. The keyboard's typing echo and screen readers **can still
speak the characters**. With `secureTextEntry` the characters are protected from them too, at the
costs listed below.

- On iOS the field's accessibility value then reports progress only (`4 of 6 entered`, as read
  from the accessibility tree on the iOS Simulator), but the keyboard's typing echo can still
  speak each character as it is typed.
- On Android the accessibility value never holds the characters, but the field's own text is the
  code: on the Android emulator it was readable in the accessibility tree, and TalkBack spoke each
  typed digit.

`OtpInput`'s hidden input is deliberately not a secure text field. `secureTextEntry` would hide the
characters from assistive technology too, but:

- iOS can show its Strong Password and Keychain UI instead of one-time-code suggestions, and clears
  a secure field when typing resumes after the field is focused again, which wipes a half-entered
  code without an `onChange('')`;
- Android switches to a password keyboard (no suggestions, a different layout on some keyboards),
  and SMS one-time-code autofill targets one-time-code fields, not passwords.

If hiding the characters from screen readers matters more than that, opt in yourself with
`textInputProps={{ secureTextEntry: true }}` and test autofill and refocusing on your devices. What
VoiceOver and TalkBack speak with a secure field has not been verified: on the Android emulator the
field's accessibility text showed only bullets, but TalkBack's speech could not be captured. Treat
`mask` as protection
against shoulder surfing, not as a secret store.

The deprecated default export differs, to keep v7.4.0's behaviour: its `secureTextEntry` masks the
cells on both platforms and, on Android only, also makes the hidden input a real secure field (with
the number pad instead of the phone pad, because Android has no secure phone keyboard; both were
confirmed on the Android emulator). On iOS it
stays mask-only, because a secure field there is cleared when typing resumes after a refocus,
which with one input would erase the whole code, and can bring up the Strong Password UI.

## Font scaling and touch targets

- Default cells scale their text with the system font size up to `maxFontSizeMultiplier` (default
  `2`, the 200% that WCAG 1.4.4 asks for). They are at least 52 pt high and grow in height with the
  text; their width is 44 pt and shrinks in narrow rows. At the largest sizes, 7 or more cells on a
  narrow screen can overflow: give `cellStyle` more room or lower the multiplier.
- The whole row (cells, gaps and padding) is one touch target, at least 52 pt high by default.

## Focus

- `autoFocus` moves focus one frame after mount, so it also works after a navigation transition.
  Moving focus without warning can disorient screen-reader users; use it on screens whose only
  task is the code.
- The library never blurs the field or dismisses the keyboard by itself. `blurOnComplete` does, if
  you set it.
- `disabled` keeps the field in the accessibility tree and reports it as disabled.
- A screen kept alive by `<Activity>`, and StrictMode in development, keep the value. When the
  screen becomes visible again, the component takes the focus state from the native input instead
  of assuming the field still has focus.

## Checklist for your screen

- A visible heading or instruction that says where the code was sent.
- An error message as text, not only a red border (`errorCellStyle` alone is not enough).
- A way to request a new code that is reachable by screen reader and keyboard.
- No time limit shorter than the user needs, or a way to extend it.
- Test with VoiceOver and TalkBack: one stop on the field, its label read (and the progress on
  iOS), completion and errors announced once.
