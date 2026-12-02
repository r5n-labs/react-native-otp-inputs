import type { ResolvedOtpOptions } from '@r5n/otp-core';
import { Platform, type TextInputProps, type TextStyle } from 'react-native';
import type { OtpInputAutoComplete } from './types';

/**
 * Functional style of the hidden `TextInput` (orchestrator decision P1, `rn-platform.md` Q2).
 * - Literal absolute positioning with zero insets: `StyleSheet.absoluteFillObject` no longer
 *   exists in React Native 0.88, and this works back to 0.76.
 * - `opacity: 0.02`: iOS ignores touches on views below 0.01 (no tap focus, no long-press Paste),
 *   and Android treats alpha 0 as invisible (no autofill session, no TalkBack).
 * - Transparent colours hide the text at that opacity; `fontSize: 1` makes taps land after the
 *   text, so the native caret stays at the end.
 * - No `lineHeight`, `letterSpacing` or `fontFamily`: fewer attribute writes on the focused iOS
 *   field, which can drop fast keystrokes (`rn-platform.md` Q5, RN #58904).
 */
export const HIDDEN_INPUT_STYLE: TextStyle = Object.freeze({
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
});

interface HiddenInputOptions {
  options: ResolvedOtpOptions;
  autoComplete: OtpInputAutoComplete;
  keyboardType: TextInputProps['keyboardType'];
}

/**
 * Platform props of the hidden input (P2, `rn-platform.md` Q1). Deliberately absent:
 * `maxLength` (native truncation cuts pastes and autofill before JavaScript sees them, G1),
 * `inputMode` (it would override `keyboardType`), `caretHidden` and `contextMenuHidden` (they
 * remove the long-press Paste/AutoFill menu), `secureTextEntry` (masking is visual; on iOS it can
 * bring up the Strong Password UI) and a controlled `selection` (it races fast typing, P3).
 * Predictive text and the keyboard's learning are off through `autoCorrect`/`spellCheck`.
 */
export const hiddenInputProps = ({
  options,
  autoComplete,
  keyboardType,
}: HiddenInputOptions): TextInputProps => {
  const autofill = autoComplete !== 'off';
  const shared: TextInputProps = {
    // React Native maps 'one-time-code' to Android `sms-otp` and iOS `oneTimeCode`.
    autoComplete: autofill ? 'one-time-code' : 'off',
    keyboardType: keyboardType ?? (options.charset === 'numeric' ? 'number-pad' : 'default'),
    autoCorrect: false,
    spellCheck: false,
    // With `casing: 'upper'` the keyboard already sends upper case, so core's transform is a
    // no-op: transforming text in `onChangeText` duplicates characters on Android (RN #23578).
    autoCapitalize: options.casing === 'upper' ? 'characters' : 'none',
    allowFontScaling: false,
    enterKeyHint: 'done',
    // Hides the caret and selection highlight without `caretHidden` (iOS uses it for the caret).
    selectionColor: 'transparent',
  };
  if (Platform.OS === 'ios') {
    return {
      ...shared,
      textContentType: autofill ? 'oneTimeCode' : 'none',
      smartInsertDelete: false,
    };
  }
  if (Platform.OS === 'android') {
    return {
      ...shared,
      cursorColor: 'transparent',
      // The landscape full-screen editor would show the raw hidden text instead of the cells.
      disableFullscreenUI: true,
      ...(autofill ? {} : { importantForAutofill: 'no' as const }),
    };
  }
  return shared;
};
