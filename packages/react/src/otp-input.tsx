import type { OtpCharset, OtpSlot } from '@r5n/otp-core';
import {
  type AriaAttributes,
  type CSSProperties,
  type FocusEventHandler,
  type ForwardRefExoticComponent,
  Fragment,
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type RefAttributes,
  useId,
  useImperativeHandle,
  useState,
} from 'react';
import { PASSIVE_STYLE, restoreStyle } from './styles';
import { focusAtEnd, type UseOtpOptions, useIsomorphicLayoutEffect, useOtp } from './use-otp';

/** What {@link OtpInputProps.render} receives besides the core slot state. */
export interface OtpSlotState {
  /** Text the slot shows by default: the character, the mask glyph, the placeholder, or `''`. */
  readonly display: string;
  /** The slot is empty and shows the placeholder. */
  readonly isPlaceholder: boolean;
  /**
   * The caret is in this empty slot: the input is focused, editable and has a collapsed
   * selection. Render a fake caret here (or use `renderCaret`, or `[data-caret]` in CSS).
   */
  readonly hasCaret: boolean;
  /** The input has the focus. */
  readonly isFocused: boolean;
  readonly isComplete: boolean;
  readonly isDisabled: boolean;
  /** `error` is set (or `aria-invalid` is true). */
  readonly isError: boolean;
}

/** Imperative API of {@link OtpInput}. */
export interface OtpInputRef {
  /** Focuses the input with the caret after the last character. */
  focus(): void;
  blur(): void;
  /** Empties the value; fires `onChange('')`. */
  clear(): void;
  /**
   * Sets the value like a user edit: sanitised, fires `onChange` and `onComplete` (when
   * controlled, once the parent's `value` confirms it). Text longer than `length`, such as an SMS
   * body, is searched for a code first; text that is neither a code nor a partial code
   * (`'Error: 15'`) is ignored.
   */
  setValue(value: string): void;
  getValue(): string;
  /** Focuses the input and selects the whole value, so typing replaces it. */
  select(): void;
  /**
   * The native `<input>`, for `setCustomValidity`, `reportValidity`, `scrollIntoView` or
   * measuring; `null` before mount and after unmount. Its value and attributes are managed.
   */
  readonly input: HTMLInputElement | null;
}

/**
 * Attributes passed to the `<input>` through `inputProps`. Excluded: the value (owned by the
 * controller), `type` (see the prop), `maxLength` (it would truncate pastes and autofill before
 * the code can be extracted), and the attributes `@r5n/otp-core/dom` writes after every option
 * change, which would override them: `autoComplete` and `inputMode` (use the props of the same
 * name), `pattern`, `spellCheck`, `autoCorrect`, `autoCapitalize` and `enterKeyHint`.
 */
export type OtpNativeInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  | 'value'
  | 'defaultValue'
  | 'type'
  | 'maxLength'
  | 'autoComplete'
  | 'inputMode'
  | 'pattern'
  | 'spellCheck'
  | 'autoCorrect'
  | 'autoCapitalize'
  | 'enterKeyHint'
  | 'children'
  | 'dangerouslySetInnerHTML'
>;

/** Props of {@link OtpInput}. */
export interface OtpInputProps extends UseOtpOptions {
  /** Focuses the input on mount. */
  autoFocus?: boolean | undefined;
  disabled?: boolean | undefined;
  /** The value can be focused and selected but not edited, pasted into or autofilled. */
  readOnly?: boolean | undefined;
  /** Form field name: the code is submitted with the form. */
  name?: string | undefined;
  /** `id` of the form the input belongs to, when it is not inside it. */
  form?: string | undefined;
  /** Native constraint: with the built-in charsets a `pattern` also rejects incomplete codes. */
  required?: boolean | undefined;
  /**
   * Hides the characters on screen: `true` shows `•` in filled slots, a non-empty string shows
   * that string (`''` means not masked, as in `react-native-otp-inputs`). The native input stays
   * `type="text"`, so screen readers still read the value; see `type`.
   */
  mask?: boolean | string | undefined;
  /**
   * Type of the native input. Default `'text'`. `'password'` (with `mask`) also hides the value
   * from assistive technology and from autocorrect and form history, but browsers then treat the
   * code as a password: Chrome's password manager offers to save it after submission (also with
   * `autoComplete="off"`), and Edge and Safari draw their password icons over the last slot.
   */
  type?: 'text' | 'password' | undefined;
  /**
   * Shown in empty slots. A string with exactly `length` characters is spread over the slots
   * (`'000000'`); any other string is shown in every empty slot (`'○'`).
   */
  placeholder?: string | undefined;
  /** Error state: sets `aria-invalid` on the input and `data-error` on the root. */
  error?: boolean | undefined;
  /**
   * Error text for assistive technology and sighted users. When given, an element
   * `<div data-otp-error-message role="alert">` is rendered right after the root (outside it, so
   * the input overlay does not cover it); while `error` is set it holds this content, is announced,
   * and is linked to the input through `aria-describedby`. Clear `error` when the user edits, so
   * the next wrong code is announced again.
   */
  errorMessage?: ReactNode | undefined;
  /** Overrides the `aria-invalid` derived from `error`. */
  'aria-invalid'?: AriaAttributes['aria-invalid'];
  /**
   * Accessible name of the input. Default: `'One-time code, 6 digits'` (`letters` or `characters`
   * for other charsets), unless `aria-labelledby` is set or a `<label>` names the input (through
   * `htmlFor={id}` or by wrapping it). The label is detected after mount, so server markup carries
   * the default until hydration.
   */
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  'aria-describedby'?: string | undefined;
  /** `id` of the input, for `<label htmlFor>`. */
  id?: string | undefined;
  /** Class of the root element. */
  className?: string | undefined;
  /** Style of the root element, merged over `position: relative`. */
  style?: CSSProperties | undefined;
  /** Class of every slot element. */
  slotClassName?: string | undefined;
  /** Content of each slot. Default: `state.display`. */
  render?: ((slot: OtpSlot, state: OtpSlotState) => ReactNode) | undefined;
  /** Rendered between two groups (see `groups`), with the index of the group before it. */
  renderSeparator?: ((groupIndex: number) => ReactNode) | undefined;
  /** Rendered inside the slot that holds the caret (see {@link OtpSlotState.hasCaret}). */
  renderCaret?: (() => ReactNode) | undefined;
  /**
   * `'allow'` (default) leaves password managers alone: 1Password, Bitwarden and others fill
   * TOTP codes into such fields, which is legitimate. `'ignore'` adds the hints 1Password,
   * LastPass, Bitwarden and Dashlane read to skip the field (for SMS or email codes).
   */
  passwordManagers?: 'allow' | 'ignore' | undefined;
  /**
   * Escape hatch: attributes and handlers for the `<input>`. They win over the props above; the
   * attributes the binder owns are excluded (see {@link OtpNativeInputProps}).
   */
  inputProps?: OtpNativeInputProps | undefined;
  onFocus?: FocusEventHandler<HTMLInputElement> | undefined;
  onBlur?: FocusEventHandler<HTMLInputElement> | undefined;
}

const MASK_GLYPH = '\u2022';

const PASSWORD_MANAGER_IGNORE = {
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const;

const PASSIVE_SELECTOR = '[data-otp-slot], [data-otp-separator]';

/** Boolean data attribute: present (`""`) or absent, so `[data-active]` works in CSS. */
const flag = (on: boolean): '' | undefined => (on ? '' : undefined);

const defaultLabel = (length: number, charset: OtpCharset | RegExp): string => {
  const unit = charset === 'numeric' ? 'digit' : charset === 'alphabetic' ? 'letter' : 'character';
  return `One-time code, ${length} ${unit}${length === 1 ? '' : 's'}`;
};

/**
 * One-time code input for React DOM: one real `<input>`, stacked invisibly over `length` slots.
 * Unstyled: style the data attributes (see the README).
 *
 * ```html
 * <div data-otp-root dir="ltr" data-complete data-disabled data-error>
 *   <div data-otp-slot data-index="0" data-active data-filled data-caret data-placeholder
 *        data-first-in-group data-last-in-group aria-hidden="true">1</div>
 *   <div data-otp-separator aria-hidden="true">...</div>
 *   <input data-otp-input autocomplete="one-time-code" inputmode="numeric" />
 * </div>
 * ```
 *
 * @example
 * ```tsx
 * <form action="/verify">
 *   <OtpInput length={6} groups={[3, 3]} name="code" autoSubmit />
 * </form>
 * ```
 */
export const OtpInput: ForwardRefExoticComponent<OtpInputProps & RefAttributes<OtpInputRef>> =
  forwardRef<OtpInputRef, OtpInputProps>(function OtpInput(props, ref) {
    const {
      autoFocus,
      disabled,
      readOnly,
      name,
      form,
      required,
      mask,
      type = 'text',
      placeholder,
      error,
      errorMessage,
      'aria-invalid': ariaInvalid,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      id,
      className,
      style,
      slotClassName,
      render,
      renderSeparator,
      renderCaret,
      passwordManagers = 'allow',
      inputProps,
      onFocus,
      onBlur,
      ...options
    } = props;
    const {
      controller,
      snapshot,
      inputRef,
      rootProps,
      inputProps: ownInputProps,
    } = useOtp(options);
    const errorId = useId();
    // A `<label>` (for the `id`, or wrapping the input) names the field; the default `aria-label`
    // would replace it (WCAG 2.5.3). `labels` is only known once the input is in the document.
    const [labelled, setLabelled] = useState(false);
    // The `value` attribute, which `form.reset()` restores and the binder then applies. Fixed at
    // mount like `defaultValue` in the controller: a later attribute change would replace the text
    // of an unedited field without an `input` event.
    const [resetValue] = useState(options.defaultValue);

    useIsomorphicLayoutEffect(() => {
      // This component always renders the input, as a child of the root, so both exist here.
      const input = inputRef.current as HTMLInputElement;
      const { labels } = input;
      const hasLabel = labels !== null && labels.length > 0;
      if (hasLabel !== labelled) setLabelled(hasLabel);
      // Strict CSP: see `restoreStyle`. Slots of a hydrated server render may lack theirs.
      const root = input.parentElement as HTMLElement;
      for (const element of root.querySelectorAll<HTMLElement>(PASSIVE_SELECTOR)) {
        restoreStyle(element, PASSIVE_STYLE);
      }
    });

    useImperativeHandle(
      ref,
      (): OtpInputRef => ({
        focus: () => {
          if (inputRef.current) focusAtEnd(inputRef.current, controller);
        },
        blur: () => inputRef.current?.blur(),
        clear: () => controller.clear(),
        setValue: (value) => controller.setValue(value),
        getValue: () => controller.getSnapshot().value,
        select: () => {
          const input = inputRef.current;
          if (!input) return;
          input.focus();
          input.select();
          // Clamped to the value; the native `select` event that follows is asynchronous.
          controller.setSelection({ start: 0, end: controller.getSnapshot().options.length });
        },
        get input() {
          return inputRef.current;
        },
      }),
      [controller, inputRef],
    );

    const { length, charset, groups } = snapshot.options;
    const { selection, isFocused, isComplete } = snapshot;
    const glyph =
      mask === true ? MASK_GLYPH : typeof mask === 'string' && mask !== '' ? mask : undefined;
    const placeholders = placeholder === undefined ? [] : Array.from(placeholder);
    const isError =
      error === true ||
      (ariaInvalid !== undefined && ariaInvalid !== false && ariaInvalid !== 'false');
    const { style: inputStyle, ...nativeInputProps } = inputProps ?? {};
    const showsError = isError && errorMessage !== undefined && errorMessage !== null;
    const describedBy =
      [ariaDescribedBy, showsError ? errorId : undefined].filter(Boolean).join(' ') || undefined;

    const root = (
      <div
        {...rootProps}
        data-disabled={flag(disabled === true)}
        data-error={flag(isError)}
        className={className}
        style={style === undefined ? rootProps.style : { ...rootProps.style, ...style }}
      >
        {snapshot.slots.map((slot) => {
          const fallback =
            placeholder === undefined
              ? undefined
              : placeholders.length === length
                ? placeholders[slot.index]
                : placeholder;
          const state: OtpSlotState = {
            display: slot.isFilled ? (glyph ?? slot.char) : (fallback ?? ''),
            isPlaceholder: !slot.isFilled && fallback !== undefined,
            hasCaret:
              slot.isActive && !slot.isFilled && selection.start === selection.end && !readOnly,
            isFocused,
            isComplete,
            isDisabled: disabled === true,
            isError,
          };
          return (
            <Fragment key={slot.index}>
              <div
                data-otp-slot=""
                data-index={slot.index}
                data-active={flag(slot.isActive)}
                data-filled={flag(slot.isFilled)}
                data-caret={flag(state.hasCaret)}
                data-placeholder={flag(state.isPlaceholder)}
                data-first-in-group={flag(slot.isFirstInGroup)}
                data-last-in-group={flag(slot.isLastInGroup)}
                aria-hidden="true"
                className={slotClassName}
                style={PASSIVE_STYLE}
              >
                {render ? render(slot, state) : state.display}
                {state.hasCaret && renderCaret ? renderCaret() : null}
              </div>
              {renderSeparator && slot.isLastInGroup && slot.groupIndex < groups.length - 1 ? (
                <div data-otp-separator="" aria-hidden="true" style={PASSIVE_STYLE}>
                  {renderSeparator(slot.groupIndex)}
                </div>
              ) : null}
            </Fragment>
          );
        })}
        <input
          {...ownInputProps}
          type={type}
          defaultValue={resetValue}
          id={id}
          name={name}
          form={form}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          // biome-ignore lint/a11y/noAutofocus: opt-in prop for screens whose only task is the code
          autoFocus={autoFocus}
          aria-label={
            ariaLabel ??
            (ariaLabelledBy === undefined && !labelled ? defaultLabel(length, charset) : undefined)
          }
          aria-labelledby={ariaLabelledBy}
          aria-describedby={describedBy}
          aria-invalid={ariaInvalid ?? (error === true ? true : undefined)}
          onFocus={onFocus}
          onBlur={onBlur}
          {...(passwordManagers === 'ignore' ? PASSWORD_MANAGER_IGNORE : undefined)}
          {...nativeInputProps}
          style={{
            ...ownInputProps.style,
            cursor: disabled === true ? 'default' : 'text',
            ...inputStyle,
          }}
        />
      </div>
    );

    return errorMessage === undefined ? (
      root
    ) : (
      <>
        {root}
        <div id={errorId} data-otp-error-message="" role="alert">
          {showsError ? errorMessage : null}
        </div>
      </>
    );
  });
