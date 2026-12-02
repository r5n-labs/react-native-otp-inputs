/**
 * `@r5n/otp-core`: framework-agnostic one-time-code input logic. No DOM or React Native
 * references; the DOM binder lives in `@r5n/otp-core/dom`.
 *
 * @packageDocumentation
 */

export { isComplete, sanitize } from './chars';
export {
  createOtpController,
  type OtpController,
  type OtpControllerOptions,
  type OtpSetValueOptions,
} from './controller';
export { extractCode } from './extract';
export { applyInput } from './input';
export {
  type OtpCasing,
  type OtpCharset,
  type OtpOptions,
  type ResolvedOtpOptions,
  resolveOptions,
} from './options';
export { getSlots } from './slots';
export type {
  OtpInputKind,
  OtpInputResult,
  OtpSelection,
  OtpSlot,
  OtpSnapshot,
} from './types';
