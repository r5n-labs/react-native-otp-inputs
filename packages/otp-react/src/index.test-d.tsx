// Type-level tests, checked by `tsc` (`bun run typecheck`); never executed.
// Every `@ts-expect-error` below asserts that the public types reject a misuse.

import { expectTypeOf } from 'bun:test';
import type {
  OtpCasing as CoreCasing,
  OtpCharset as CoreCharset,
  OtpController as CoreController,
  OtpSelection as CoreSelection,
  OtpSlot as CoreSlot,
  OtpSnapshot as CoreSnapshot,
  OtpControllerOptions,
} from '@r5n/otp-core';
import {
  type ComponentProps,
  type ComponentPropsWithRef,
  createRef,
  type ForwardRefExoticComponent,
  type ReactElement,
  type RefAttributes,
} from 'react';
// #293: every public type is importable from the package entry.
import {
  type OtpAutoComplete,
  type OtpCasing,
  type OtpCharset,
  type OtpController,
  OtpInput,
  type OtpInputDirection,
  type OtpInputElementProps,
  type OtpInputElementRef,
  type OtpInputMode,
  type OtpInputProps,
  type OtpInputRef,
  type OtpNativeInputProps,
  type OtpRootProps,
  type OtpSelection,
  type OtpSlot,
  type OtpSlotState,
  type OtpSnapshot,
  type UseOtpOptions,
  type UseOtpResult,
  useOtp,
} from './index';

// Core types are re-exported unchanged.
expectTypeOf<OtpCasing>().toEqualTypeOf<CoreCasing>();
expectTypeOf<OtpCharset>().toEqualTypeOf<CoreCharset>();
expectTypeOf<OtpController>().toEqualTypeOf<CoreController>();
expectTypeOf<OtpSelection>().toEqualTypeOf<CoreSelection>();
expectTypeOf<OtpSlot>().toEqualTypeOf<CoreSlot>();
expectTypeOf<OtpSnapshot>().toEqualTypeOf<CoreSnapshot>();
expectTypeOf<OtpAutoComplete>().toEqualTypeOf<'one-time-code' | 'off'>();
expectTypeOf<OtpInputMode>().toEqualTypeOf<'numeric' | 'text' | 'none'>();
// W:#3: the same values as `direction` in react-native-otp-inputs.
expectTypeOf<OtpInputDirection>().toEqualTypeOf<'ltr' | 'rtl' | 'auto'>();
expectTypeOf<OtpRootProps['dir']>().toEqualTypeOf<'ltr' | 'rtl' | undefined>();

// The component accepts callback refs and ref objects.
expectTypeOf(OtpInput).toEqualTypeOf<
  ForwardRefExoticComponent<OtpInputProps & RefAttributes<OtpInputRef>>
>();
expectTypeOf<ComponentProps<typeof OtpInput>>().toExtend<OtpInputProps>();
expectTypeOf<ComponentPropsWithRef<typeof OtpInput>['ref']>().toExtend<
  ((instance: OtpInputRef | null) => void) | { current: OtpInputRef | null } | null | undefined
>();
expectTypeOf<OtpInputRef>().toEqualTypeOf<{
  focus(): void;
  blur(): void;
  clear(): void;
  setValue(value: string): void;
  getValue(): string;
  select(): void;
  // W:#22: the native element.
  readonly input: HTMLInputElement | null;
}>();
expectTypeOf<UseOtpOptions>().toExtend<OtpControllerOptions>();
expectTypeOf<OtpInputProps>().toExtend<UseOtpOptions>();

const ref = createRef<OtpInputRef>();
<OtpInput
  ref={ref}
  length={6}
  charset={/[A-F0-9]/}
  casing="upper"
  groups={[3, 3]}
  mask="*"
  autoComplete="off"
  inputMode="text"
  passwordManagers="ignore"
  direction="auto"
  error
  errorMessage={<strong>Wrong code</strong>}
  aria-invalid="true"
  inputProps={{ className: 'native', onKeyDown: () => {}, 'aria-describedby': 'hint' }}
  onChange={(value) => expectTypeOf(value).toEqualTypeOf<string>()}
  onComplete={(value) => expectTypeOf(value).toEqualTypeOf<string>()}
  render={(slot, state) => {
    expectTypeOf(slot).toEqualTypeOf<OtpSlot>();
    expectTypeOf(state).toEqualTypeOf<OtpSlotState>();
    return slot.char;
  }}
  renderSeparator={(groupIndex) => {
    expectTypeOf(groupIndex).toEqualTypeOf<number>();
    return null;
  }}
/>;
<OtpInput
  length={4}
  ref={(handle) => {
    expectTypeOf(handle).toEqualTypeOf<OtpInputRef | null>();
  }}
/>;

// Optional props accept explicit `undefined` (`exactOptionalPropertyTypes`), so wrappers can
// forward their own optional props.
const forwarded: OtpInputProps = {
  length: 6,
  value: undefined,
  defaultValue: undefined,
  onChange: undefined,
  mask: undefined,
  render: undefined,
  inputProps: undefined,
};
<OtpInput {...forwarded} />;

// @ts-expect-error: `length` is required.
<OtpInput />;
// @ts-expect-error: unknown password manager mode.
<OtpInput length={6} passwordManagers="deny" />;
// @ts-expect-error: unknown autocomplete token.
<OtpInput length={6} autoComplete="on" />;
// @ts-expect-error: the value belongs to the controller, not to `inputProps`.
<OtpInput length={6} inputProps={{ value: '1' }} />;
// @ts-expect-error: a native `maxLength` would truncate pastes and autofill (G1).
<OtpInput length={6} inputProps={{ maxLength: 6 }} />;
// W:#9: the binder owns these attributes and would override them.
// @ts-expect-error: use the `autoComplete` prop.
<OtpInput length={6} inputProps={{ autoComplete: 'off' }} />;
// @ts-expect-error: use the `inputMode` prop.
<OtpInput length={6} inputProps={{ inputMode: 'tel' }} />;
// @ts-expect-error: the binder derives `pattern` from the charset.
<OtpInput length={6} inputProps={{ pattern: '\\d{6}' }} />;
// @ts-expect-error: the binder sets `spellcheck="false"`.
<OtpInput length={6} inputProps={{ spellCheck: true }} />;
// @ts-expect-error: the binder sets `autocorrect="off"`.
<OtpInput length={6} inputProps={{ autoCorrect: 'on' }} />;
// @ts-expect-error: the binder derives `autocapitalize` from `casing`.
<OtpInput length={6} inputProps={{ autoCapitalize: 'characters' }} />;
// @ts-expect-error: the binder sets `enterkeyhint="done"`.
<OtpInput length={6} inputProps={{ enterKeyHint: 'go' }} />;
// @ts-expect-error: unknown direction.
<OtpInput length={6} direction="vertical" />;
// @ts-expect-error: `onChange` receives the code, not an event.
<OtpInput length={6} onChange={(event: Event) => event} />;

// Headless: the returned props spread onto plain elements.
expectTypeOf(useOtp).parameter(0).toEqualTypeOf<UseOtpOptions>();
expectTypeOf(useOtp).returns.toEqualTypeOf<UseOtpResult>();
expectTypeOf<UseOtpResult['controller']>().toEqualTypeOf<OtpController>();
expectTypeOf<UseOtpResult['snapshot']>().toEqualTypeOf<OtpSnapshot>();
expectTypeOf<UseOtpResult['slots']>().toEqualTypeOf<readonly OtpSlot[]>();
expectTypeOf<UseOtpResult['rootProps']>().toEqualTypeOf<OtpRootProps>();
expectTypeOf<UseOtpResult['inputProps']>().toEqualTypeOf<OtpInputElementProps>();
expectTypeOf<UseOtpResult['inputRef']>().toEqualTypeOf<OtpInputElementRef>();
expectTypeOf<OtpNativeInputProps>().not.toHaveProperty('value');

export function Headless(): ReactElement {
  const otp = useOtp({ length: 4, autoSubmit: true });
  return (
    <div {...otp.rootProps}>
      {otp.slots.map((slot) => (
        <span key={slot.index}>{slot.char}</span>
      ))}
      <input {...otp.inputProps} aria-label="Code" />
    </div>
  );
}
