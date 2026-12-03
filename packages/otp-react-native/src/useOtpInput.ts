import { createOtpController, type OtpController } from '@r5n/otp-core';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { I18nManager, type TextInputProps, type ViewStyle } from 'react-native';
import {
  accessibilityValue,
  announce,
  announcementText,
  defaultLabel,
  useAnnounceOnRise,
} from './accessibility';
import { DECORATION_PROPS } from './Cell';
import { useClipboardAutofill } from './clipboard';
import { forbiddenKeys, warnOnce, withoutKeys } from './dev';
import { HIDDEN_INPUT_STYLE, hiddenInputProps } from './hiddenInput';
import { TEXT_INPUT_MANAGED_PROPS } from './managedProps';
import type {
  OtpHiddenInputProps,
  OtpInputCellState,
  OtpInputRef,
  OtpTextInputRef,
  UseOtpInputOptions,
  UseOtpInputResult,
} from './types';
import { type CreateController, useOtpController } from './useOtpController';

const MASK_GLYPH = '•';

type SelectionChangeEvent = Parameters<NonNullable<TextInputProps['onSelectionChange']>>[0];
type FocusEvent = Parameters<NonNullable<TextInputProps['onFocus']>>[0];
type BlurEvent = Parameters<NonNullable<TextInputProps['onBlur']>>[0];

/** React Native reports UTF-16 offsets; core counts code points (core T5). */
const toCodePoints = (text: string, offset: number): number =>
  Array.from(text.slice(0, offset)).length;

/**
 * Keeps the caret at the end (orchestrator decisions G12 and P3): typing always appends and
 * Backspace removes the last character, whatever cell was tapped. A range (Select All before
 * Paste) is mirrored instead, so the cells show it and core replaces it.
 */
const followSelection = (
  controller: OtpController,
  input: RefObject<OtpTextInputRef | null>,
  { start, end }: { start: number; end: number },
): void => {
  const { value } = controller.getSnapshot();
  if (start !== end) {
    controller.setSelection({ start: toCodePoints(value, start), end: toCodePoints(value, end) });
    return;
  }
  // Only a caret before the end is pinned. One beyond it belongs to a native edit whose change
  // event has not arrived yet: the order of change and selection events differs per platform
  // (`rn-platform.md` Q5). `setSelection` is guarded because the `TextInput` mock of React Native's
  // Jest preset (0.86 and later) has none, and a custom input given to `useOtpInput` may not; a
  // stale call (an edit already queued natively) is dropped by React Native's event-count check.
  if (end < value.length) input.current?.setSelection?.(value.length, value.length);
  const caret = Array.from(value).length;
  controller.setSelection({ start: caret, end: caret });
};

/**
 * Headless code input: the state, cell render data and hidden `TextInput` props behind
 * `OtpInput`, for building a custom layout.
 *
 * @example
 * ```tsx
 * const otp = useOtpInput({ length: 6, onComplete: verify });
 * return (
 *   <View style={otp.rowStyle}>
 *     {otp.cells.map((cell) => (
 *       <View key={cell.index} {...otp.decorationProps}>
 *         <Text>{cell.displayChar}</Text>
 *       </View>
 *     ))}
 *     <TextInput {...otp.inputProps} />
 *   </View>
 * );
 * ```
 */
export function useOtpInput(options: UseOtpInputOptions): UseOtpInputResult {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const inputRef = useRef<OtpTextInputRef | null>(null);

  const create = useCallback<CreateController>((seed) => {
    const { length, charset, casing, groups, value, defaultValue } = latest.current;
    const controller = createOtpController({
      length,
      charset,
      casing,
      groups,
      value,
      defaultValue: seed ? seed.value : defaultValue,
      // Callbacks read the latest props, so a new `onChange` identity never re-creates anything.
      onChange: (next) => latest.current.onChange?.(next),
      onComplete: (next) => {
        const current = latest.current;
        current.onComplete?.(next);
        announce(announcementText(current.accessibilityTexts?.complete, 'complete'));
        if (current.blurOnComplete) inputRef.current?.blur();
      },
    });
    // A replacement after revival takes its focus from the native input, not from the destroyed
    // controller: the input may have blurred while its events went nowhere (C:S3-1).
    if (seed !== undefined && inputRef.current?.isFocused?.() === true) controller.setFocused(true);
    return controller;
  }, []);

  const {
    length,
    charset,
    casing,
    groups,
    value,
    autoFocus,
    disabled,
    error,
    mask,
    placeholder,
    direction,
    autoComplete = 'auto',
    keyboardType,
    accessibilityLabel,
    accessibilityHint,
    accessibilityTexts,
    textInputProps,
    testID,
  } = options;
  const { controller, snapshot } = useOtpController(create, {
    length,
    charset,
    casing,
    groups,
    value,
  });

  useEffect(() => {
    if (!autoFocus) return;
    // Deferred by a frame: focusing during a navigation transition often opens no keyboard
    // (`rn-platform.md` Q2).
    const frame = requestAnimationFrame(() => {
      if (!latest.current.disabled) inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  useClipboardAutofill(controller, options.clipboardAutofill);

  const blockedInputProps = forbiddenKeys(textInputProps, TEXT_INPUT_MANAGED_PROPS);
  const blocked = blockedInputProps.join(', ');
  useEffect(() => {
    if (!__DEV__ || blocked === '') return;
    warnOnce(
      `textInputProps:${blocked}`,
      `${blocked
        .split(', ')
        .map((key) => `textInputProps.${key}`)
        .join(', ')} ignored: the ` +
        'component manages these props, or they break paste, autofill or screen readers on the ' +
        'hidden input (C:S3-6).',
    );
  }, [blocked]);

  const controlled = value !== undefined;
  const wasControlled = useRef(controlled);
  const readOnlyValue = controlled && options.onChange === undefined && disabled !== true;
  useEffect(() => {
    if (!__DEV__) return;
    if (readOnlyValue) {
      warnOnce(
        'value-without-onChange',
        '`value` was passed without `onChange`, so every edit is reverted. Pass `onChange`, ' +
          'use `defaultValue` for an uncontrolled input, or set `disabled` (W:#21).',
      );
    }
    if (controlled !== wasControlled.current) {
      warnOnce(
        'controlled-switch',
        `an input switched from ${wasControlled.current ? 'controlled' : 'uncontrolled'} to ` +
          `${controlled ? 'controlled' : 'uncontrolled'}. Keep \`value\` either always defined or ` +
          'always undefined for the lifetime of the input (W:#21).',
      );
    }
    wasControlled.current = controlled;
  }, [readOnlyValue, controlled]);

  const errorText = announcementText(accessibilityTexts?.error, 'error');
  useAnnounceOnRise(error === true, errorText);

  // `input` is a getter on the result and on `OtpInput`'s handle, read live (W:#22).
  const actions = useMemo<Omit<OtpInputRef, 'input'>>(
    () => ({
      focus: () => {
        if (!latest.current.disabled) inputRef.current?.focus();
      },
      blur: () => inputRef.current?.blur(),
      clear: () => controller.clear(),
      setValue: (next) => controller.setValue(next),
      getValue: () => controller.getSnapshot().value,
      isFocused: () => controller.getSnapshot().isFocused,
    }),
    [controller],
  );

  const handlers = useMemo(
    () => ({
      onChangeText: (text: string): void => {
        // No selection: the caret is pinned to the end, which lets core locate the edit (core B2).
        controller.input(text);
        latest.current.textInputProps?.onChangeText?.(text);
      },
      onSelectionChange: (event: SelectionChangeEvent): void => {
        followSelection(controller, inputRef, event.nativeEvent.selection);
        latest.current.textInputProps?.onSelectionChange?.(event);
      },
      onFocus: (event: FocusEvent): void => {
        controller.setFocused(true);
        latest.current.onFocus?.(event);
        latest.current.textInputProps?.onFocus?.(event);
      },
      onBlur: (event: BlurEvent): void => {
        controller.setFocused(false);
        latest.current.onBlur?.(event);
        latest.current.textInputProps?.onBlur?.(event);
      },
    }),
    [controller],
  );

  const glyph =
    mask === true ? MASK_GLYPH : typeof mask === 'string' && mask !== '' ? mask : undefined;
  const isError = error === true;
  const isDisabled = disabled === true;
  const { slots, options: resolved } = snapshot;

  const cells = useMemo(() => {
    const hints = Array.from(placeholder ?? '');
    const perCell = hints.length === resolved.length;
    return slots.map((slot): OtpInputCellState => {
      const hint = perCell ? (hints[slot.index] ?? '') : (placeholder ?? '');
      return Object.freeze({
        index: slot.index,
        char: slot.char,
        displayChar: slot.isFilled ? (glyph ?? slot.char) : hint,
        isFilled: slot.isFilled,
        isActive: slot.isActive,
        isPlaceholder: !slot.isFilled && hint !== '',
        isMasked: glyph !== undefined,
        isError,
        isDisabled,
        groupIndex: slot.groupIndex,
        isFirstInGroup: slot.isFirstInGroup,
        isLastInGroup: slot.isLastInGroup,
      });
    });
  }, [slots, resolved.length, placeholder, glyph, isError, isDisabled]);

  const rtl = direction === 'rtl' || (direction === 'auto' && I18nManager.isRTL);
  const rowStyle = useMemo<ViewStyle>(
    () => ({ flexDirection: 'row', direction: rtl ? 'rtl' : 'ltr' }),
    [rtl],
  );

  // Managed props are dropped, so none can re-enable `maxLength` (G1), `caretHidden` or the
  // other P1-forbidden props (C:S3-6).
  const extraInputProps = withoutKeys(textInputProps, blockedInputProps);
  const inputProps: OtpHiddenInputProps = {
    ...hiddenInputProps({ options: resolved, autoComplete, keyboardType }),
    ...extraInputProps,
    ...handlers,
    ref: inputRef,
    // Controlled: rejected characters never stay in the native buffer (G7).
    value: snapshot.value,
    editable: !isDisabled,
    style: [textInputProps?.style, HIDDEN_INPUT_STYLE],
    accessibilityLabel:
      accessibilityLabel ?? textInputProps?.accessibilityLabel ?? defaultLabel(resolved),
    accessibilityHint: accessibilityHint ?? textInputProps?.accessibilityHint,
    accessibilityState: { ...textInputProps?.accessibilityState, disabled: isDisabled },
    accessibilityValue: accessibilityValue(
      snapshot.value,
      resolved.length,
      glyph !== undefined,
      isError ? errorText : '',
      accessibilityTexts,
    ),
    testID: testID ?? textInputProps?.testID,
  };

  // No object spread here: a Babel setup that compiles it to `Object.assign` reads the `input`
  // getter once, so `input` would stay `null` (W:#22). React Native's preset (0.86 and later) leaves
  // object spread alone, but other toolchains might not.
  return {
    focus: actions.focus,
    blur: actions.blur,
    clear: actions.clear,
    setValue: actions.setValue,
    getValue: actions.getValue,
    isFocused: actions.isFocused,
    get input() {
      return inputRef.current;
    },
    snapshot,
    cells,
    decorationProps: DECORATION_PROPS,
    inputProps,
    rowStyle,
    pressableProps: { onPress: actions.focus, disabled: isDisabled, accessible: false },
    controller,
  };
}
