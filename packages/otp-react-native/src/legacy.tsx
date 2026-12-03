import { resolveOptions } from '@r5n/otp-core';
import {
  forwardRef,
  type ReactElement,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  I18nManager,
  Keyboard,
  type KeyboardTypeOptions,
  Platform,
  type StyleProp,
  StyleSheet,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { CellAppearance } from './Cell';
import { warnOnce } from './dev';
import { OtpInput } from './OtpInput';
import type { OtpClipboardProvider, OtpInputRef } from './types';

/** Clipboard module for the v7 wrapper, for example `@react-native-clipboard/clipboard`. */
export type OtpLegacyClipboard = Pick<OtpClipboardProvider, 'getString' | 'hasString'>;

/**
 * Props of the deprecated v7-compatible default export.
 * @deprecated Use `OtpInputProps` with the named `OtpInput` export.
 */
export interface OtpInputsProps
  extends Omit<TextInputProps, 'style' | 'keyboardType' | 'defaultValue'> {
  /** Maps to `length`. Default `4`. */
  numberOfInputs?: number | undefined;
  /** Maps to `onChange`. */
  handleChange?: ((otpCode: string) => void) | undefined;
  /**
   * Fills the code, as in v7: shown at mount (and reported through `handleChange`), and every
   * later non-empty change is applied as if entered (`handleChange`, then `onComplete` behaviour).
   */
  defaultValue?: string | undefined;
  /**
   * Reads the clipboard through `clipboard`, which is required since v8 (no native dependency).
   * Default: on when `clipboard` is given.
   */
  autofillFromClipboard?: boolean | undefined;
  /** Also read the clipboard at this interval while focused and incomplete. */
  autofillListenerIntervalMS?: number | undefined;
  /** New in v8: the clipboard module to read from (only read, never written). */
  clipboard?: OtpLegacyClipboard | undefined;
  /** Default `'phone-pad'`, as in v7. */
  keyboardType?: KeyboardTypeOptions | undefined;
  /**
   * Hides the code. The cells always show `•` (`mask`).
   *
   * - Android: the hidden input is also a real secure field (`secureTextEntry`), as in v7.4.0, so
   *   TalkBack and other accessibility services do not get the code. Android treats only text and
   *   number fields as passwords, so `keyboardType` `'phone-pad'` (the default) becomes
   *   `'number-pad'`.
   * - iOS: mask only. A secure iOS field clears itself when typing resumes after a refocus (with
   *   one input that would erase the whole code), and it can offer the Strong Password UI.
   *
   * The named `OtpInput` export does not do this; it takes `secureTextEntry` as an opt-in through
   * `textInputProps`.
   */
  secureTextEntry?: boolean | undefined;
  /** Row of cells. */
  style?: StyleProp<ViewStyle>;
  /** Maps to `focusedCellStyle`. */
  focusStyles?: StyleProp<ViewStyle>;
  /** Maps to `cellStyle`. */
  inputContainerStyles?: StyleProp<ViewStyle>;
  /** Maps to `cellTextStyle`. */
  inputStyles?: StyleProp<TextStyle>;
  /**
   * Reverses the cells, as in v7: the first character is in the right-most cell when `isRTL`
   * differs from `I18nManager.isRTL` (v7 reversed the cells inside a row that React Native mirrors
   * in right-to-left apps). So in a right-to-left app `isRTL` puts the first character on the left.
   * Maps to `direction: 'rtl'` or `'ltr'`.
   */
  isRTL?: boolean | undefined;
  /** Test ID of the hidden input (default `'otpInput'`); cells get `${testIDPrefix}-cell-<index>`. */
  testIDPrefix?: string | undefined;
}

/**
 * Ref of the deprecated default export.
 * @deprecated Use `OtpInputRef`.
 */
export interface OtpInputsRef {
  /** Empties the value and calls `handleChange('')`, also when already empty. Never touches the clipboard. */
  reset(): void;
  focus(): void;
}

/** v7 props that cannot work with a single hidden input (or would break it). */
const IGNORED = [
  'selectTextOnFocus',
  'clearTextOnFocus',
  'caretHidden',
  'contextMenuHidden',
  'maxLength',
  'value',
  'selection',
  'pointerEvents',
  'inputMode',
] as const;

const styles = StyleSheet.create({
  // v7's default container style.
  container: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});

const dismissKeyboard = (): void => Keyboard.dismiss();

/**
 * v8 accepts an integer from 1 to 32 for `numberOfInputs` (core's `length`), and core throws a
 * `RangeError` that names `length`. Rethrow it naming the v7 prop the app actually set (P:S4-7).
 */
const checkNumberOfInputs = (numberOfInputs: number): void => {
  try {
    resolveOptions({ length: numberOfInputs });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new RangeError(
      `@r5n/otp-react-native: invalid \`numberOfInputs\` (${String(numberOfInputs)}), which v8 ` +
        `passes to OtpInput as \`length\`: ${reason}`,
    );
  }
};

const toProvider = (
  clipboard: OtpLegacyClipboard,
  intervalMs: number | undefined,
): OtpClipboardProvider => ({
  // Bound, so class-based clipboard modules keep their `this`.
  getString: clipboard.getString.bind(clipboard),
  hasString: clipboard.hasString?.bind(clipboard),
  intervalMs,
});

/**
 * v7-compatible wrapper around {@link OtpInput}, kept for one major version: accepts any
 * character (`charset: 'any'`) and dismisses the keyboard on completion, as v7 did.
 *
 * @deprecated Use the named export: `import { OtpInput } from '@r5n/otp-react-native'`.
 */
export const OtpInputs = forwardRef<OtpInputsRef, OtpInputsProps>(function OtpInputs(
  {
    numberOfInputs = 4,
    handleChange,
    defaultValue,
    autofillFromClipboard,
    autofillListenerIntervalMS,
    clipboard,
    keyboardType = 'phone-pad',
    style,
    focusStyles,
    inputContainerStyles,
    inputStyles,
    isRTL = false,
    testIDPrefix = 'otpInput',
    autoFocus,
    placeholder,
    secureTextEntry,
    editable,
    readOnly,
    onFocus,
    onBlur,
    accessibilityLabel,
    accessibilityHint,
    autoComplete,
    testID,
    placeholderTextColor,
    maxFontSizeMultiplier,
    allowFontScaling,
    selectTextOnFocus,
    clearTextOnFocus,
    caretHidden,
    contextMenuHidden,
    maxLength,
    value,
    selection,
    pointerEvents,
    inputMode,
    ...textInputProps
  },
  ref,
): ReactElement {
  checkNumberOfInputs(numberOfInputs);
  const inner = useRef<OtpInputRef>(null);
  const onChange = useRef(handleChange);
  useLayoutEffect(() => {
    onChange.current = handleChange;
  });
  useImperativeHandle(
    ref,
    () => ({
      reset: () => {
        const input = inner.current;
        // v7 always reported the reset; `clear()` is silent when nothing changes (C:S4-3).
        if (input?.getValue() === '') onChange.current?.('');
        else input?.clear();
      },
      focus: () => inner.current?.focus(),
    }),
    [],
  );

  // v7 re-applied every new non-empty `defaultValue` and reported it, which is how v7 apps filled a
  // code from an SMS listener (C:S2-1). `null` until mount.
  const appliedDefault = useRef<string | null>(null);
  useEffect(() => {
    const previous = appliedDefault.current;
    appliedDefault.current = defaultValue ?? '';
    if (!defaultValue || defaultValue === previous) return;
    // At mount the cells already show it (initial value); v7 reported it through `handleChange`.
    if (previous === null) onChange.current?.(inner.current?.getValue() ?? '');
    else inner.current?.setValue(defaultValue);
  }, [defaultValue]);

  const passed = {
    selectTextOnFocus,
    clearTextOnFocus,
    caretHidden,
    contextMenuHidden,
    maxLength,
    value,
    selection,
    pointerEvents,
    inputMode,
  };
  // v7 cells had no look of their own: under v7 style props the built-in one would add borders,
  // padding and sizes the app never asked for (C:S3-7).
  const v7Styled =
    inputContainerStyles !== undefined || inputStyles !== undefined || focusStyles !== undefined;
  const ignored = IGNORED.filter((name) => passed[name] !== undefined).join(', ');
  // A real secure field on Android only; iOS is mask only (see `secureTextEntry`). Android's
  // `TextView.isPasswordInputType` accepts only the text and number classes, and a phone-class
  // field with the password variation stays readable (device-android finding 3).
  const secureAndroid = secureTextEntry === true && Platform.OS === 'android';
  // A module that failed to load, or `{}` from untyped code, is no clipboard (#269): the types stop
  // TypeScript callers, but binding `getString` of such a value would throw while rendering.
  const usableClipboard = typeof clipboard?.getString === 'function' ? clipboard : undefined;
  const wantsClipboard = autofillFromClipboard === true || autofillListenerIntervalMS !== undefined;
  const missingClipboard = wantsClipboard && usableClipboard === undefined;

  useEffect(() => {
    if (!__DEV__) return;
    warnOnce(
      'deprecated',
      'the default export (the v7 API) is deprecated and will be removed in the next major version. ' +
        "Use `import { OtpInput } from '@r5n/otp-react-native'`; see the migration guide. " +
        'Clipboard autofill is now off unless you pass a `clipboard` provider.',
    );
  }, []);
  useEffect(() => {
    if (!__DEV__ || ignored === '') return;
    warnOnce(`ignored:${ignored}`, `ignored v7 props (no effect in v8): ${ignored}.`);
  }, [ignored]);
  useEffect(() => {
    if (!__DEV__ || !missingClipboard) return;
    warnOnce(
      'clipboard',
      'autofillFromClipboard needs a clipboard provider since v8, which has no native dependencies. ' +
        'Pass `clipboard={Clipboard}` (from @react-native-clipboard/clipboard) or ' +
        '`clipboard={{ getString: Clipboard.getStringAsync, hasString: Clipboard.hasStringAsync }}` (expo-clipboard).',
    );
  }, [missingClipboard]);

  return (
    <CellAppearance.Provider value={v7Styled ? 'none' : 'default'}>
      <OtpInput
        ref={inner}
        length={numberOfInputs}
        charset="any"
        defaultValue={defaultValue}
        onChange={handleChange}
        onComplete={dismissKeyboard}
        autoFocus={autoFocus}
        disabled={editable === false || readOnly === true}
        mask={secureTextEntry === true}
        placeholder={placeholder}
        keyboardType={secureAndroid && keyboardType === 'phone-pad' ? 'number-pad' : keyboardType}
        autoComplete={autoComplete === 'off' ? 'off' : 'auto'}
        direction={(isRTL === true) !== I18nManager.isRTL ? 'rtl' : 'ltr'}
        clipboardAutofill={
          autofillFromClipboard === false || usableClipboard === undefined
            ? false
            : toProvider(usableClipboard, autofillListenerIntervalMS)
        }
        onFocus={onFocus}
        onBlur={onBlur}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        textInputProps={
          secureAndroid ? { ...textInputProps, secureTextEntry: true } : textInputProps
        }
        testID={testID ?? testIDPrefix}
        style={style ?? styles.container}
        cellStyle={inputContainerStyles}
        focusedCellStyle={focusStyles}
        cellTextStyle={inputStyles}
        placeholderTextColor={placeholderTextColor}
        // The types of React Native 0.86 also allow `null` ("inherit") here, which `OtpInput` does
        // not declare: the value is forwarded unchanged, as the strict types of later releases say.
        maxFontSizeMultiplier={
          allowFontScaling === false ? 1 : (maxFontSizeMultiplier as number | undefined)
        }
      />
    </CellAppearance.Provider>
  );
});
