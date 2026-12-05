# Changelog

## 8.1.0 (2026-12-05)

### 🪨 Features

- [`88ecc3d`](https://github.com/r5n-labs/react-native-otp-inputs/commit/88ecc3d) feat: v8

### Dependency updates
- `@r5n/otp-core` 0.1.0 → 0.2.0

## 8.0.1 (2026-12-03)

### 🪨 Fix a crash of the deprecated default export when the clipboard has no getString, and document the clipboard baseline on Android 10 and later

<details>
<summary>Description</summary>

  **Fixes**
  
  - The deprecated default export no longer throws while rendering when `clipboard` is a value without a `getString` function, for example `{}` or a module that failed to load. It is treated as no clipboard, with the existing development warning when `autofillFromClipboard` is set (#269).
  
  **Documentation**
  
  - Clipboard autofill: an empty first read counts as the baseline, so on Android 10 and later a code copied long before can still be filled in once. The guide now says so, and shows how to switch autofill on from the first focus (#259). This has not been run on an Android 10 device.
  - The migration guide no longer says that the library never dismisses the keyboard: the deprecated default export does, once the code is complete (#304).
</details>

### 🪨 Bug fixes

- [`57648ec`](https://github.com/r5n-labs/react-native-otp-inputs/commit/57648ec) fix(otp-react-native): treat a clipboard without getString as none, and document the baseline (#332)
  <details>
  <summary>Details</summary>

  The deprecated default export bound `clipboard.getString` while rendering, so `clipboard={{}}`
  (untyped callers, or a module that failed to load) threw. Such a value is now no clipboard.
  
  Documents that an empty first clipboard read counts as the baseline, so on Android 10 and later a
  code copied long before can still be filled in once, and how to switch autofill on from the first
  focus. Corrects the migration guide, which said the library never dismisses the keyboard: the
  deprecated default export does, once the code is complete.
  
  Adds a render-phase warning check for the default export in StrictMode, and a source guard against
  importing a clipboard package. Adds a patch stone for @r5n/otp-react-native.
  </details>

## 8.0.0 (2026-12-03)

### 🪨 Rewrite on a single native `TextInput` and the headless `@r5n/otp-core`. The v7 component stays available as a deprecated default export. Migration guide: [v7 to v8](https://github.com/r5n-labs/react-native-otp-inputs/blob/develop/docs/otp-inputs/migration/v7-to-v8.md).

<details>
<summary>Description</summary>

  **Breaking changes**
  
  - The package is renamed from `react-native-otp-inputs` to `@r5n/otp-react-native`: uninstall the old one, install the new one and change the import path. `react-native-otp-inputs` stays on npm at 7.4.0.
  - Requires `react-native` 0.86 or newer and `react` 19.2.3 or newer (the lowest React Native version the React Native team still supported on 2026-12-02, with the React version it requires). Apps on older versions stay on 7.x.
  - The `@react-native-clipboard/clipboard` peer dependency is gone. Clipboard autofill is opt-in through `clipboardAutofill={{ getString }}`, so you can pass `@react-native-clipboard/clipboard`, `expo-clipboard` or any other source. When enabled, it ignores the code already in the clipboard at mount, applies a changed clipboard only if it contains a code, and never writes to the clipboard. It reads on focus and on return to the app. On Android, clipboard autofill also reads when the window regains focus (React Native's `AppState` `focus` event), for example after the notification shade closes; unit-tested, not yet verified on a device (Expo Go does not deliver the event); `intervalMs` is the fallback.
  - New named export `OtpInput`, plus `useOtpInput` for custom UIs and `OtpInputRef` (`focus`, `blur`, `clear`, `setValue`, `getValue`, `isFocused`). Every public type is exported.
  - The default export is the v7-compatible wrapper (props type `OtpInputsProps`). It is deprecated, warns once in development, and will be removed in the next major version.
    - It maps `numberOfInputs`, `handleChange`, `inputStyles`, `inputContainerStyles`, `focusStyles`, `isRTL`, `secureTextEntry`, `editable`, `readOnly`, `placeholderTextColor`, `maxFontSizeMultiplier`, `allowFontScaling` and `testIDPrefix` to the new props. Passing any of the three style props turns off the built-in cell look, so the cells look as they did in v7.
    - Test IDs changed: v7 gave each box `otpInput-0` to `otpInput-N` (from `testIDPrefix`). v8 puts `otpInput` (or `testID`) on the hidden input and `otpInput-cell-N` on the cells. Detox, Maestro and Testing Library tests must type into the input; on iOS the cells are hidden from the accessibility tree, so assert the input's accessibility value instead.
    - `secureTextEntry` masks the cells with `•`. On Android the hidden input also stays a real secure field, as in v7.4.0, and uses `number-pad` instead of `phone-pad` while secure, because Android does not treat a phone-pad field as a password field. On iOS it is mask only: the hidden input is no longer a secure text field.
    - `style` is merged over the component's base row (centred, with an 8 pt gap) instead of replacing the container style.
    - `isRTL` becomes `direction: 'rtl'` when it differs from `I18nManager.isRTL`, and `'ltr'` otherwise, which reproduces v7's layout in left-to-right and right-to-left apps.
    - A `defaultValue` that changes after mount fills the code as if it had been entered, and is reported through `handleChange`, as in v7.
    - `autofillFromClipboard` needs the new `clipboard` prop, because v8 has no native dependency.
    - It ignores `selectTextOnFocus`, `clearTextOnFocus`, `caretHidden`, `contextMenuHidden`, `maxLength`, `value`, `selection`, `pointerEvents` and `inputMode`, which would break the single input, and names them in one development warning.
  - One hidden `TextInput` covers the whole row of cells, replacing one input per digit. The operating system handles typing, deletion, paste and one-time-code autofill. The whole row is the touch target.
  - `OtpInput` never dismisses the keyboard. Set `blurOnComplete` to restore that. The legacy default export still dismisses on completion, as v7 did.
  - `OtpInput` accepts digits only by default (`charset: 'numeric'`). The legacy default export keeps v7's `charset: 'any'`.
  - The value has no gaps. Deleting a character in the middle shifts the rest left, as in a text field.
  - Cells are laid out left to right by default (`direction: 'ltr'`). `'rtl'` mirrors them, and `'auto'` follows `I18nManager`. The value is always in reading order; the array is never reversed.
  - `onComplete` fires after `onChange` each time typing, paste, autofill or `ref.setValue()` produces a different complete code, including when one complete code is edited into another. A `value` the parent sets never fires `onChange` or `onComplete`.
  - In controlled mode, `onChange` fires at the edit, and `onComplete` waits until the parent's next `value` answers it. If the parent accepts the code, `onComplete` fires with it. If the parent normalises the value in `onChange` (upper-casing, stripping spaces), `onComplete` fires once with the parent's own complete value. If the parent reverts, or reports an incomplete value, it is dropped. Set `value` synchronously in `onChange`; for asynchronous flows, use an uncontrolled field and `ref.setValue()`.
  - `textInputProps` and `cellProps` can no longer override the props the component manages (`value`, `maxLength`, `selection`, `editable` and others). TypeScript rejects them, and at runtime they are dropped with a development warning. `secureTextEntry` remains an explicit opt-in.
  - The default accessibility label is "One-time code, 6 digits" (or `letters`, `characters`). The test ID is no longer used as the accessibility label. Text scales up to 200% by default (`maxFontSizeMultiplier: 2`).
  - `reset()` (legacy) clears the value, always calls `handleChange('')` and no longer clears the clipboard. `handleChange` no longer defaults to `console.log`.
  
  **New**
  
  - Controlled `value` or uncontrolled `defaultValue`, with `onChange` and `onComplete`.
  - `charset` (`numeric`, `alphanumeric`, `alphabetic`, `any` or a `RegExp`), `casing` and `groups`, applied to typing, paste, autofill and `setValue`. A pasted SMS or clipboard text such as "Your code is 123-456" yields `123456`, and text that holds no code never fills the field.
  - `mask`, `placeholder`, `error`, `disabled`, `autoFocus` and `autoComplete` (`'auto'` or `'one-time-code'`, or `'off'`).
  - Per-state styles (`cellStyle`, `focusedCellStyle`, `filledCellStyle`, `errorCellStyle`, `cellTextStyle`, `separatorStyle`) and render props (`renderCell`, `renderSeparator`). `useOtpInput()` returns `decorationProps` that keep custom cells away from touches and screen readers.
  - Development warnings for a `value` without `onChange`, a switch between controlled and uncontrolled, ignored props, and a clipboard read that never settles.
  - ES module and CommonJS builds with type declarations. Jest works with the React Native preset and needs no `transformIgnorePatterns` entry.
  - Works in Expo Go (no native modules) and without `setNativeProps`.
  
  Addresses #322, #321, #320, #319, #315, #310, #306, #305, #304, #302, #300, #297, #293, #269, #268, #265, #260 and #259 (please confirm on devices). #297 is addressed in part: deleting a middle digit behaves as in a text field, and codes with holes are not supported. #276 (Android SMS User Consent) is covered by a documentation recipe.
  
  Smoke-tested on the iOS Simulator (iOS 27.1) and on an Android emulator (API 35, Pixel 7), both in Expo Go debug builds, and in unit tests; release builds, physical devices, Samsung/SwiftKey keyboards, VoiceOver, TalkBack gestures, TalkBack speech inside a secure field, the Android notification-shade clipboard pickup and real SMS autofill are unverified; please report device results.
  
  Thanks to `Fay-Hu`, `xjdqq`, `alikazemkhanloo`, `hirbod`, `crieggalder`, `JohnBerd`, `ahansson89`, `lovelytingy`, `manish-vasisst103`, `mapirpg`, `ozdemiremrah` and `yogeshmuli`, whose reports and patches shaped this release.
</details>

### Dependency updates
- `@r5n/otp-core` 0.0.0 → 0.1.0

> Releases after 7.0.0 (7.1.0 to 7.4.0) are recorded only in
> [GitHub releases](https://github.com/r5n-labs/react-native-otp-inputs/releases). The v6 and v7
> entries below are kept as history. Their install instructions, with
> `@react-native-clipboard/clipboard` as a required peer dependency, do not apply to v8: v8 has no
> native dependencies, and clipboard autofill is an opt-in that takes the clipboard module you pass.

## v7.0.0 (31/03/2021)

`@react-native-community/clipboard` has been changed to `@react-native-clipboard/clipboard`.

Now installation process should be:

```bash
$ yarn add react-native-otp-inputs @react-native-clipboard/clipboard
```

### BREAKING CHANGE

## v6.0.0 (04/07/2020)

### BREAKING CHANGE

- `Clipboard` has been extracted from `react-native` core as part of [Lean Core](https://github.com/facebook/react-native/issues/23313). Now this module uses [Clipboard](https://github.com/react-native-clipboard/clipboard). Additional steps needed are:

```bash
$ yarn add @react-native-community/clipboard
$ npx pod-install
```

For android, the package will be linked automatically on build.

<details>
  <summary>For React Native version 0.59 or older</summary>

### React Native <= 0.59

run the following command to link the package:

```
$ react-native link @react-native-community/clipboard
```

For iOS, make sure you install the pod file.

```
cd ios && pod install && cd ..
```

or you could follow the instructions to [manually link the project](https://reactnative.dev/docs/linking-libraries-ios#manual-linking)
