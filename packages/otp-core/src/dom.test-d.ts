// Type-level tests for `@r5n/otp-core/dom`, checked by `tsc`; never executed.
import { expectTypeOf } from 'bun:test';
import { type AttachOptions, attachOtpInput } from './dom';
import { createOtpController, type OtpController } from './index';

declare const input: HTMLInputElement;
const controller = createOtpController({ length: 6 });

expectTypeOf(attachOtpInput).parameters.toEqualTypeOf<
  [HTMLInputElement, OtpController, (AttachOptions | undefined)?]
>();
expectTypeOf(attachOtpInput(input, controller)).toEqualTypeOf<() => void>();
attachOtpInput(input, controller, {
  inputMode: 'numeric',
  autoComplete: 'one-time-code',
  name: 'code',
});
attachOtpInput(input, controller, { inputMode: undefined, name: undefined });

declare const textarea: HTMLTextAreaElement;
// @ts-expect-error: only `<input>` elements are supported.
attachOtpInput(textarea, controller);
// @ts-expect-error: unknown input mode.
attachOtpInput(input, controller, { inputMode: 'decimal' });
// @ts-expect-error: unknown autocomplete token.
attachOtpInput(input, controller, { autoComplete: 'on' });
