/**
 * Type-level tests of the public API: checked by `bun run typecheck`, never run by `bun test`. Each
 * `@ts-expect-error` below is the assertion itself: it fails the typecheck if the line compiles.
 */
import { createRef, type ReactElement } from 'react';
import { PlatformColor, Text } from 'react-native';
import OtpInputs, {
  type OtpCasing,
  type OtpCellProps,
  type OtpCharset,
  type OtpClipboardProvider,
  type OtpController,
  type OtpDecorationProps,
  type OtpHiddenInputProps,
  OtpInput,
  type OtpInputAccessibilityTexts,
  type OtpInputAutoComplete,
  type OtpInputCellState,
  type OtpInputDirection,
  type OtpInputProps,
  type OtpInputRef,
  type OtpInputsProps,
  type OtpInputsRef,
  type OtpLegacyClipboard,
  type OtpSelection,
  type OtpSlot,
  type OtpSnapshot,
  type OtpTextInputProps,
  type OtpTextInputRef,
  type UseOtpInputOptions,
  type UseOtpInputResult,
  useOtpInput,
} from '../index';
import type { CELL_MANAGED_PROPS, TEXT_INPUT_MANAGED_PROPS } from '../managedProps';
import type { OtpCellManagedProp, OtpTextInputManagedProp } from '../types';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const expectType = <T extends true>(): T | undefined => undefined;

// Every prop and callback type is exported by name (#293).
export type Exported = [
  OtpCasing,
  OtpCellProps,
  OtpCharset,
  OtpClipboardProvider,
  OtpController,
  OtpHiddenInputProps,
  OtpInputAccessibilityTexts,
  OtpInputAutoComplete,
  OtpInputCellState,
  OtpInputDirection,
  OtpInputProps,
  OtpInputRef,
  OtpInputsProps,
  OtpInputsRef,
  OtpLegacyClipboard,
  OtpSelection,
  OtpSlot,
  OtpSnapshot,
  OtpTextInputProps,
  OtpTextInputRef,
  UseOtpInputOptions,
  UseOtpInputResult,
];

expectType<Equal<OtpInputDirection, 'ltr' | 'rtl' | 'auto'>>();
expectType<Equal<Parameters<NonNullable<OtpInputProps['onComplete']>>, [value: string]>>();
expectType<Equal<ReturnType<OtpInputRef['getValue']>, string>>();
expectType<Equal<OtpInputCellState['char'], string>>();

export const full = (): ReactElement => {
  const ref = createRef<OtpInputRef>();
  return (
    <OtpInput
      ref={ref}
      length={6}
      charset="alphanumeric"
      casing="upper"
      groups={[3, 3]}
      value="12"
      onChange={(value: string) => value}
      onComplete={(value: string) => value}
      autoFocus
      disabled={false}
      error
      mask="*"
      placeholder="-"
      autoComplete="off"
      keyboardType="default"
      direction="auto"
      blurOnComplete
      clipboardAutofill={{ getString: async () => '', intervalMs: 1000 }}
      accessibilityLabel="Code"
      accessibilityTexts={{ complete: false, progress: (filled, length) => `${filled}/${length}` }}
      textInputProps={{ returnKeyType: 'done', onSubmitEditing: () => undefined }}
      testID="otp"
      cellStyle={{ width: 40 }}
      focusedCellStyle={{ borderColor: 'red' }}
      filledCellStyle={{ borderColor: 'black' }}
      errorCellStyle={{ borderColor: 'orange' }}
      cellTextStyle={{ fontSize: 20 }}
      placeholderTextColor="grey"
      renderCell={(cell: OtpInputCellState) => <Text>{cell.displayChar}</Text>}
      renderSeparator={(groupIndex: number) => <Text>{groupIndex}</Text>}
      cellProps={{ nativeID: 'cell' }}
      maxFontSizeMultiplier={2}
    />
  );
};

// @ts-expect-error `length` is required.
export const noLength = (): ReactElement => <OtpInput />;

// @ts-expect-error The caret always follows the value: there is no free caret mode (G12).
export const freeCaret = (): ReactElement => <OtpInput length={4} caret="free" />;

// @ts-expect-error `direction` takes 'ltr', 'rtl' or 'auto'.
export const badDirection = (): ReactElement => <OtpInput length={4} direction="right" />;

// @ts-expect-error The hidden input's value is owned by the component.
export const ownValue = (): ReactElement => <OtpInput length={4} textInputProps={{ value: '1' }} />;

export const maxLength = (): ReactElement => {
  // @ts-expect-error `maxLength` would truncate pasted SMS text before the code is found (#310).
  const textInputProps: OtpTextInputProps = { maxLength: 4 };
  return <OtpInput length={4} textInputProps={textInputProps} />;
};

export const caretHidden = (): OtpTextInputProps => ({
  // @ts-expect-error `caretHidden` removes the long-press Paste and AutoFill menu (C:S3-6).
  caretHidden: true,
});

export const secureTextEntry = (): OtpTextInputProps => ({ secureTextEntry: true });

export const ariaHidden = (): OtpCellProps => ({
  // @ts-expect-error Cells must stay hidden from screen readers (C:S3-6).
  'aria-hidden': false,
});

// The runtime lists of managed props match the public types exactly.
expectType<Equal<(typeof TEXT_INPUT_MANAGED_PROPS)[number], OtpTextInputManagedProp>>();
expectType<Equal<(typeof CELL_MANAGED_PROPS)[number], OtpCellManagedProp>>();

// Same autofill value as `@r5n/otp-react` (W:#20).
export const webAutoComplete = (): ReactElement => (
  <OtpInput length={4} autoComplete="one-time-code" placeholderTextColor={PlatformColor('label')} />
);

export const headless = (): string => {
  const otp: UseOtpInputResult = useOtpInput({ length: 4 });
  const inputRef: OtpHiddenInputProps['ref'] = otp.inputProps.ref;
  const hidden: OtpDecorationProps = otp.decorationProps;
  return `${otp.snapshot.value}${otp.cells.length}${inputRef.current === null}${hidden.pointerEvents}`;
};

// The v7 API keeps compiling (G9).
export const legacy = (): ReactElement => {
  const ref = createRef<OtpInputsRef>();
  ref.current?.reset();
  return (
    <OtpInputs
      ref={ref}
      numberOfInputs={6}
      handleChange={(code: string) => code}
      autofillFromClipboard={false}
      autofillListenerIntervalMS={1000}
      clipboard={{ getString: async () => '', hasString: async () => false }}
      inputContainerStyles={{ borderWidth: 1 }}
      focusStyles={{ borderColor: 'red' }}
      inputStyles={{ fontSize: 20 }}
      isRTL
      testIDPrefix="otp"
      secureTextEntry
      selectTextOnFocus={false}
      keyboardType="phone-pad"
    />
  );
};

// @ts-expect-error The v7 ref has no `setValue`.
export const legacyRef = (ref: OtpInputsRef): void => ref.setValue('1');

// W:#22: the native input, read-only, typed as the `TextInput` instance; not on the v7 ref.
export const nativeInput = (ref: OtpInputRef): OtpTextInputRef | null => ref.input;
export const assignInput = (ref: OtpInputRef): void => {
  // @ts-expect-error `input` is read-only.
  ref.input = null;
};
// @ts-expect-error The v7 ref keeps its contract: `reset` and `focus` only.
export const legacyInput = (ref: OtpInputsRef): unknown => ref.input;
