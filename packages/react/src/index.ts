'use client';

/**
 * `@r5n/otp-react`: one-time code input for React DOM, built on `@r5n/otp-core`.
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
  OtpInput,
  type OtpInputProps,
  type OtpInputRef,
  type OtpNativeInputProps,
  type OtpSlotState,
} from './otp-input';
export {
  type OtpAutoComplete,
  type OtpInputDirection,
  type OtpInputElementProps,
  type OtpInputElementRef,
  type OtpInputMode,
  type OtpRootProps,
  type UseOtpOptions,
  type UseOtpResult,
  useOtp,
} from './use-otp';
