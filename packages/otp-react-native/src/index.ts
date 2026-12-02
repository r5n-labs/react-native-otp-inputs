/**
 * `react-native-otp-inputs`: one-time code input for React Native, built on `@r5n/otp-core`.
 *
 * @packageDocumentation
 */

export type {
  OtpCasing,
  OtpCharset,
  OtpController,
  OtpSelection,
  OtpSlot,
  OtpSnapshot,
} from '@r5n/otp-core';
export {
  OtpInputs as default,
  type OtpInputsProps,
  type OtpInputsRef,
  type OtpLegacyClipboard,
} from './legacy';
export { OtpInput } from './OtpInput';
export type {
  OtpCellProps,
  OtpClipboardProvider,
  OtpDecorationProps,
  OtpHiddenInputProps,
  OtpInputAccessibilityTexts,
  OtpInputAutoComplete,
  OtpInputCellState,
  OtpInputDirection,
  OtpInputProps,
  OtpInputRef,
  OtpTextInputProps,
  OtpTextInputRef,
  UseOtpInputOptions,
  UseOtpInputResult,
} from './types';
export { useOtpInput } from './useOtpInput';
