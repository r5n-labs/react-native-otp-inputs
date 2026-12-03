import type { OtpController, OtpOptions, OtpSnapshot } from '@r5n/otp-core';
import type { ComponentRef, ReactNode, RefObject } from 'react';
import type {
  ColorValue,
  StyleProp,
  TextInput,
  TextInputProps,
  TextStyle,
  ViewProps,
  ViewStyle,
} from 'react-native';

/**
 * Layout direction of the row of cells. The value is always stored in logical order; only the
 * row is mirrored.
 * - `'ltr'` (default): codes read left to right, also in right-to-left apps.
 * - `'rtl'`: the first character is in the right-most cell.
 * - `'auto'`: follows `I18nManager.isRTL`.
 */
export type OtpInputDirection = 'ltr' | 'rtl' | 'auto';

/**
 * OS one-time-code autofill. `'auto'` (or its alias `'one-time-code'`, the value
 * `@r5n/otp-react` uses) offers SMS codes (iOS `oneTimeCode`, Android `sms-otp`); `'off'` opts the
 * field out of autofill.
 */
export type OtpInputAutoComplete = 'auto' | 'one-time-code' | 'off';

/**
 * Clipboard access injected by the app, so the package needs no native clipboard module. Works
 * with `@react-native-clipboard/clipboard` (pass the default export) and `expo-clipboard`
 * (`{ getString: Clipboard.getStringAsync, hasString: Clipboard.hasStringAsync }`).
 */
export interface OtpClipboardProvider {
  /** Reads the clipboard text. Never written to: the component only reads. */
  getString(): Promise<string>;
  /**
   * Optional cheap check run before `getString`. Returning `false` skips the read, which avoids
   * the iOS 16+ paste prompt when the clipboard has no text. iOS can report no text while it is
   * still presenting the keyboard, so after an empty result on focus or on return to the
   * foreground the clipboard is checked once more about 800 ms later.
   */
  hasString?: (() => Promise<boolean>) | undefined;
  /**
   * Also read every `intervalMs` milliseconds while the input is focused and incomplete. Without
   * it the clipboard is read only on focus and when the app returns to the foreground (plus the
   * one later check described under `hasString`).
   */
  intervalMs?: number | undefined;
}

/**
 * Texts read by screen readers. Defaults are English; override them to localise. Announcements
 * are queued behind speech in progress on iOS.
 */
export interface OtpInputAccessibilityTexts {
  /** Announced when the code becomes complete; `false` disables it. Default `'Code complete'`. */
  complete?: string | false | undefined;
  /**
   * Announced when `error` turns on, and part of the field's accessibility value while it stays
   * on; `false` disables it. Default `'Incorrect code'`. Only a change from `false` to `true` is
   * announced: turn `error` off when the user edits the code, so a second wrong code is announced
   * too.
   */
  error?: string | false | undefined;
  /** Progress part of the field's accessibility value. Default `` `${filled} of ${length} entered` ``. */
  progress?: ((filled: number, length: number) => string) | undefined;
}

/** Instance of the hidden native `TextInput`. */
export type OtpTextInputRef = ComponentRef<typeof TextInput>;

/**
 * Props of the hidden `TextInput` that the component manages, or that would break paste, autofill
 * or screen readers on it (P1). Passed anyway (from JavaScript or through a cast), they are
 * dropped with a development warning (C:S3-6).
 */
export type OtpTextInputManagedProp =
  | 'value'
  | 'defaultValue'
  | 'maxLength'
  | 'selection'
  | 'editable'
  | 'readOnly'
  | 'caretHidden'
  | 'contextMenuHidden'
  | 'pointerEvents'
  | 'selectTextOnFocus'
  | 'clearTextOnFocus'
  | 'inputMode';

/**
 * Extra props for the hidden `TextInput` (escape hatch). The props in `OtpTextInputManagedProp`
 * cannot be passed. Overriding the functional props it sets (style,
 * autofill, keyboard) is possible but voids the platform guarantees described in the docs.
 * `secureTextEntry` is allowed as an opt-in that hides the characters from screen readers too, at
 * the cost described in the accessibility docs (iOS clears a secure field when typing resumes after
 * refocusing, and may offer password AutoFill).
 */
export type OtpTextInputProps = Omit<TextInputProps, OtpTextInputManagedProp>;

/** Props spread onto the hidden `TextInput` by {@link UseOtpInputResult.inputProps}. */
export type OtpHiddenInputProps = TextInputProps & { ref: RefObject<OtpTextInputRef | null> };

/**
 * Props of a cell's `View` that keep it out of touches and screen readers (P4). Passed in
 * `cellProps` anyway, they are dropped with a development warning (C:S3-6).
 */
export type OtpCellManagedProp =
  | 'children'
  | 'style'
  | 'testID'
  | 'pointerEvents'
  | 'aria-hidden'
  | 'accessible'
  | 'accessibilityElementsHidden'
  | 'importantForAccessibility';

/** Extra props applied to the `View` of every cell. */
export type OtpCellProps = Omit<ViewProps, OtpCellManagedProp>;

/** Props that hide a decorative view from touches and screen readers; see `decorationProps`. */
export interface OtpDecorationProps {
  readonly pointerEvents: 'none';
  readonly accessibilityElementsHidden: true;
  readonly importantForAccessibility: 'no-hide-descendants';
}

/** Render state of one cell: primitives only, so memoised cells re-render only when it changes. */
export interface OtpInputCellState {
  /** Position of the cell, from 0, in logical order. */
  readonly index: number;
  /** The entered character, `''` when empty. Not masked: render `displayChar` to honour `mask`. */
  readonly char: string;
  /** What the default cell shows: the character, the mask glyph, the placeholder, or `''`. */
  readonly displayChar: string;
  readonly isFilled: boolean;
  /** The caret is on this cell while the input is focused. */
  readonly isActive: boolean;
  /** `displayChar` is the placeholder. */
  readonly isPlaceholder: boolean;
  readonly isMasked: boolean;
  readonly isError: boolean;
  readonly isDisabled: boolean;
  /** Index of the group (see `groups`) the cell belongs to. */
  readonly groupIndex: number;
  readonly isFirstInGroup: boolean;
  readonly isLastInGroup: boolean;
}

/** Imperative API of {@link OtpInput} (via `ref`) and of {@link useOtpInput}. */
export interface OtpInputRef {
  /** Focuses the hidden input (no-op while `disabled`). */
  focus(): void;
  blur(): void;
  /**
   * Empties the value. Fires `onChange('')` only when the value was not already empty. Never
   * touches the clipboard.
   */
  clear(): void;
  /**
   * Sets the value as if the user entered it: fires `onChange` when the value changes and, for a
   * complete code, `onComplete` (in controlled mode, once the parent confirms it; see
   * `onComplete`). `''` clears. Text longer than `length` (an SMS body) is searched for a code;
   * otherwise only a bare code is set (`'12'`, `'123 456'`), and other text (`'Error: 15'`) is
   * ignored: the value stays and no callback fires.
   */
  setValue(value: string): void;
  getValue(): string;
  isFocused(): boolean;
  /**
   * The hidden native `TextInput` instance, for measuring or for native methods the component does
   * not wrap. `null` before mount and after unmount. It reads the current instance on every access,
   * so it stays valid after React re-runs the effects of a mounted input (StrictMode,
   * `<Activity>`). The same name as `OtpInputRef.input` in `@r5n/otp-react` (W:#22). The component
   * owns the value, selection and managed props: change those through this API, not on the
   * instance.
   */
  readonly input: OtpTextInputRef | null;
}

/** Behaviour options shared by {@link OtpInput} and {@link useOtpInput}. */
export interface UseOtpInputOptions extends OtpOptions {
  /**
   * Controlled value. Updates from the parent never fire `onChange`; a change the parent does not
   * accept is reverted on the next render. A parent update fires `onComplete` only to confirm a
   * complete value the user just entered (see `onComplete`).
   */
  value?: string | undefined;
  /** Initial value when uncontrolled. Read once; never fires callbacks. */
  defaultValue?: string | undefined;
  /** Called once per visible change of the value, from the input event (never during render). */
  onChange?: ((value: string) => void) | undefined;
  /**
   * Called when a user action, paste, autofill, clipboard autofill or `ref.setValue()` produces a
   * different complete value. Uncontrolled: right after `onChange`. Controlled (`value` set): after
   * the parent confirms that value, that is, once the next render passes it back as `value`; if
   * the parent passes a different value instead, `onComplete` does not fire.
   */
  onComplete?: ((value: string) => void) | undefined;
  /** Focuses the input one frame after mount (deferred, so it survives navigation transitions). */
  autoFocus?: boolean | undefined;
  /** Makes the input non-editable and reports the disabled state to screen readers. */
  disabled?: boolean | undefined;
  /** Shows the error styles and announces `accessibilityTexts.error` when it turns on. */
  error?: boolean | undefined;
  /**
   * Hides the characters in the cells: `true` shows `•`, a string shows that glyph (`''` means not
   * masked). The value is not changed. Screen readers: on iOS the field's value then reports only
   * progress, but typing echo and the field's text can still speak the characters on both
   * platforms; pass `textInputProps={{ secureTextEntry: true }}` to hide them from assistive
   * technology too (see `OtpTextInputProps`).
   */
  mask?: boolean | string | undefined;
  /**
   * Shown in empty cells. A string of exactly `length` characters gives each cell its own
   * character; any other string is shown whole in every empty cell.
   */
  placeholder?: string | undefined;
  /** Default `'auto'`. */
  autoComplete?: OtpInputAutoComplete | undefined;
  /** Default: `'number-pad'` for the numeric charset, `'default'` otherwise. */
  keyboardType?: TextInputProps['keyboardType'];
  /** Default `'ltr'`. */
  direction?: OtpInputDirection | undefined;
  /** Blurs the input (closing the keyboard) right after `onComplete`. Default `false`. */
  blurOnComplete?: boolean | undefined;
  /** Opt-in clipboard autofill. Default `false`: the clipboard is never read. */
  clipboardAutofill?: false | OtpClipboardProvider | undefined;
  /**
   * Default `'One-time code, <length> digits'`: `digit(s)` for the numeric charset, `letter(s)` for
   * alphabetic, `character(s)` otherwise (for example `'One-time code, 6 digits'`).
   */
  accessibilityLabel?: string | undefined;
  accessibilityHint?: string | undefined;
  accessibilityTexts?: OtpInputAccessibilityTexts | undefined;
  onFocus?: TextInputProps['onFocus'];
  onBlur?: TextInputProps['onBlur'];
  /** See {@link OtpTextInputProps}. */
  textInputProps?: OtpTextInputProps | undefined;
  /** Test ID of the hidden input; cells get `` `${testID}-cell-${index}` ``. */
  testID?: string | undefined;
}

/** Everything needed to render a custom code input around the hidden `TextInput`. */
export interface UseOtpInputResult extends OtpInputRef {
  /** Current state of the core controller (value, selection, slots, completion, focus). */
  snapshot: OtpSnapshot;
  /** Render state of every cell, with `mask`, `placeholder`, `error` and `disabled` applied. */
  cells: readonly OtpInputCellState[];
  /**
   * Spread onto every cell and separator view: hides them from touches and screen readers, so the
   * hidden input stays the only accessibility element (P4, W:#15).
   */
  decorationProps: OtpDecorationProps;
  /**
   * Spread onto a `TextInput` rendered **last** inside the row, so it covers the cells and owns
   * every tap, long-press paste, autofill and screen-reader focus.
   */
  inputProps: OtpHiddenInputProps;
  /** Style for the row that contains the cells and the input (`flexDirection` and `direction`). */
  rowStyle: ViewStyle;
  /** For a `Pressable` around custom cells when the input does not cover them. */
  pressableProps: { onPress: () => void; disabled: boolean; accessible: false };
  /** The underlying `@r5n/otp-core` controller (advanced use). */
  controller: OtpController;
}

/** Props of {@link OtpInput}. */
export interface OtpInputProps extends UseOtpInputOptions {
  /** Row that contains the cells. */
  style?: StyleProp<ViewStyle>;
  cellStyle?: StyleProp<ViewStyle>;
  /** Applied to the active cell while focused. Precedence: cell < filled < focused < error. */
  focusedCellStyle?: StyleProp<ViewStyle>;
  filledCellStyle?: StyleProp<ViewStyle>;
  errorCellStyle?: StyleProp<ViewStyle>;
  /**
   * Style of the cell text. The default colour follows the system colour scheme (`useColorScheme`:
   * near-black in light mode, white in dark mode); set `color` here when the app's theme does not
   * follow the system scheme.
   */
  cellTextStyle?: StyleProp<TextStyle>;
  /** Colour of placeholder characters (applied after `cellTextStyle`). Default `'#8E8E93'`. */
  placeholderTextColor?: ColorValue | undefined;
  /** Style of the spacer between groups (see `groups`). */
  separatorStyle?: StyleProp<ViewStyle>;
  /** Replaces the content of every cell; the cell styles are then not applied. */
  renderCell?: ((state: OtpInputCellState) => ReactNode) | undefined;
  /** Content of the spacer between groups; `groupIndex` is the group before it. */
  renderSeparator?: ((groupIndex: number) => ReactNode) | undefined;
  cellProps?: OtpCellProps | undefined;
  /**
   * Largest font scale of the cell text (Dynamic Type, font size settings). Default `2` (200%,
   * WCAG 1.4.4). The text shrinks to fit its cell (`adjustsFontSizeToFit`, down to half size on
   * iOS), so long codes at the largest sizes get smaller digits instead of clipped ones.
   */
  maxFontSizeMultiplier?: number | undefined;
}
