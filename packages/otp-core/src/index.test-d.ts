// Type-level tests, checked by `tsc` (`bun run typecheck`); never executed.
// Every `@ts-expect-error` below asserts that the public types reject a misuse.
import { expectTypeOf } from 'bun:test';
import {
  applyInput,
  createOtpController,
  extractCode,
  getSlots,
  isComplete,
  type OtpCasing,
  type OtpCharset,
  type OtpController,
  type OtpControllerOptions,
  type OtpInputKind,
  type OtpInputResult,
  type OtpOptions,
  type OtpSelection,
  type OtpSetValueOptions,
  type OtpSlot,
  type OtpSnapshot,
  type ResolvedOtpOptions,
  resolveOptions,
  sanitize,
} from './index';

expectTypeOf<OtpCharset>().toEqualTypeOf<'numeric' | 'alphanumeric' | 'alphabetic' | 'any'>();
expectTypeOf<OtpCasing>().toEqualTypeOf<'preserve' | 'upper' | 'lower'>();
expectTypeOf<OtpInputKind>().toEqualTypeOf<'type' | 'delete' | 'paste' | 'replace'>();

const options = resolveOptions({
  length: 6,
  charset: /[a-f0-9]/i,
  casing: 'upper',
  groups: [3, 3],
});
expectTypeOf(options).toEqualTypeOf<ResolvedOtpOptions>();
expectTypeOf(options.groups).toEqualTypeOf<readonly number[]>();
expectTypeOf(options.charset).toEqualTypeOf<OtpCharset | RegExp>();

// Optional options accept explicit `undefined`, so adapters can forward optional props.
const forwarded: OtpOptions = {
  length: 4,
  charset: undefined,
  casing: undefined,
  groups: undefined,
};
expectTypeOf(forwarded).toExtend<OtpOptions>();

// @ts-expect-error: `length` is required.
resolveOptions({});
// @ts-expect-error: unknown charset.
resolveOptions({ length: 6, charset: 'hex' });
// @ts-expect-error: unknown casing.
resolveOptions({ length: 6, casing: 'title' });
// @ts-expect-error: groups are numbers.
resolveOptions({ length: 6, groups: ['3', '3'] });

expectTypeOf(sanitize).parameters.toEqualTypeOf<[string, ResolvedOtpOptions]>();
expectTypeOf(sanitize).returns.toEqualTypeOf<string>();
expectTypeOf(isComplete).returns.toEqualTypeOf<boolean>();
expectTypeOf(extractCode).returns.toEqualTypeOf<string | null>();
// @ts-expect-error: pure functions need resolved options, so validation cannot be skipped.
sanitize('123', { length: 6 });

const result = applyInput(
  { value: '1', selection: { start: 1, end: 1 } },
  '12',
  undefined,
  options,
);
expectTypeOf(result).toEqualTypeOf<OtpInputResult>();
expectTypeOf(result.kind).toEqualTypeOf<OtpInputKind>();
// A snapshot can be passed as the previous state.
declare const snapshot: OtpSnapshot;
applyInput(snapshot, '12', { start: 2, end: 2 }, snapshot.options);
// @ts-expect-error: the previous state needs a selection.
applyInput({ value: '1' }, '12', undefined, options);

const slots = getSlots('12', { start: 2, end: 2 }, true, options);
expectTypeOf(slots).toEqualTypeOf<readonly OtpSlot[]>();
expectTypeOf<OtpSlot>().toEqualTypeOf<{
  readonly index: number;
  readonly char: string;
  readonly isFilled: boolean;
  readonly isActive: boolean;
  readonly groupIndex: number;
  readonly isFirstInGroup: boolean;
  readonly isLastInGroup: boolean;
}>();
expectTypeOf<OtpSelection>().toEqualTypeOf<{ readonly start: number; readonly end: number }>();
// @ts-expect-error: slots are read-only.
slots[0] = slots[1];

const controller = createOtpController({
  length: 6,
  defaultValue: '12',
  onChange: (value) => expectTypeOf(value).toEqualTypeOf<string>(),
  onComplete: undefined,
});
expectTypeOf(controller).toEqualTypeOf<OtpController>();
expectTypeOf(controller.getSnapshot()).toEqualTypeOf<OtpSnapshot>();
expectTypeOf(controller.subscribe(() => {})).toEqualTypeOf<() => void>();
expectTypeOf(controller.update).parameters.toEqualTypeOf<[Partial<OtpControllerOptions>]>();
expectTypeOf<OtpSetValueOptions>().toEqualTypeOf<{ silent?: boolean | undefined }>();
controller.input('123');
controller.input('123', { start: 3, end: 3 });
controller.setValue('123', { silent: true });
controller.update({ value: undefined, charset: 'alphanumeric' });
// @ts-expect-error: the snapshot is immutable.
controller.getSnapshot().value = '1';
// @ts-expect-error: `update` validates option types too.
controller.update({ length: '6' });
// @ts-expect-error: callbacks receive the value.
createOtpController({ length: 6, onChange: (value: number) => value });
