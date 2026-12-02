import {
  createOtpController,
  type OtpCharset,
  type OtpController,
  type OtpControllerOptions,
  type OtpSlot,
  type OtpSnapshot,
} from '@r5n/otp-core';
import { type AttachOptions, attachOtpInput } from '@r5n/otp-core/dom';
import {
  type CSSProperties,
  type MouseEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { INPUT_STYLE, ROOT_STYLE, restoreStyle } from './styles';

/** `autocomplete` token of the input. */
export type OtpAutoComplete = NonNullable<AttachOptions['autoComplete']>;

/** Virtual keyboard hint (`inputmode`) of the input. */
export type OtpInputMode = NonNullable<AttachOptions['inputMode']>;

/**
 * Layout direction of the slots, as in `react-native-otp-inputs`. The value is always in logical
 * order; only the row is mirrored.
 * - `'ltr'` (default): codes read left to right, also on right-to-left pages.
 * - `'rtl'`: the first character is in the right-most slot.
 * - `'auto'`: follows the page (the root has no `dir` and inherits it).
 */
export type OtpInputDirection = 'ltr' | 'rtl' | 'auto';

/** Options of {@link useOtp}: the controller options plus input behaviour. */
export interface UseOtpOptions extends OtpControllerOptions {
  /** `'one-time-code'` (default) lets iOS Safari and Chrome on Android offer SMS codes. */
  autoComplete?: OtpAutoComplete | undefined;
  /** Virtual keyboard. Default: `'numeric'` for the numeric charset, otherwise `'text'`. */
  inputMode?: OtpInputMode | undefined;
  /**
   * Right after `onComplete`, submit the input's form (`input.form`, which honours the `form`
   * attribute) with `requestSubmit()`, so validation and `submit` handlers run (a temporary
   * submit button where `requestSubmit` is missing, as in Safari before 16). Enter does not submit
   * the code that was just auto-submitted again; it does once the value changes. Default `false`.
   */
  autoSubmit?: boolean | undefined;
  /** Default `'ltr'`: see {@link OtpInputDirection}. */
  direction?: OtpInputDirection | undefined;
}

/**
 * Ref object holding the `<input>`. Declared structurally, so the exported type does not depend on
 * how `@types/react` defines `RefObject`; this shape is accepted by the `ref` of an `<input>`.
 */
export interface OtpInputElementRef {
  current: HTMLInputElement | null;
}

/** Props to spread on the element that contains the slots and the input. */
export interface OtpRootProps {
  readonly 'data-otp-root': '';
  /** `'ltr'` or `'rtl'` from `direction`; absent for `'auto'`, so the page direction applies. */
  readonly dir: 'ltr' | 'rtl' | undefined;
  readonly 'data-complete': '' | undefined;
  readonly style: CSSProperties;
  /** Moves the focus to the input when a part of the root outside the input is pressed. */
  readonly onMouseDown: (event: MouseEvent<HTMLElement>) => void;
}

/** Props to spread on the `<input>`. React never renders its value: the binder mirrors it. */
export interface OtpInputElementProps {
  readonly ref: OtpInputElementRef;
  readonly type: 'text';
  readonly autoComplete: OtpAutoComplete;
  readonly inputMode: OtpInputMode;
  readonly 'data-otp-input': '';
  /** Stacks the input transparently over its positioned parent; see `OtpInput`. */
  readonly style: CSSProperties;
}

/** Result of {@link useOtp}. */
export interface UseOtpResult {
  /** The store. Its identity changes only when React re-runs effects of a kept component. */
  readonly controller: OtpController;
  readonly snapshot: OtpSnapshot;
  /** `snapshot.slots`: one render state per cell. */
  readonly slots: readonly OtpSlot[];
  readonly inputRef: OtpInputElementRef;
  readonly rootProps: OtpRootProps;
  readonly inputProps: OtpInputElementProps;
}

const defaultInputMode = (charset: OtpCharset | RegExp | undefined): OtpInputMode =>
  charset === undefined || charset === 'numeric' ? 'numeric' : 'text';

/** `form.requestSubmit()`, or the click on a temporary submit button that it replaces. */
const submitForm = (form: HTMLFormElement): void => {
  // Safari before 16 has no `requestSubmit`. Clicking a submit button runs the same constraint
  // validation and `submit` handlers; `requestSubmit` polyfills do the same.
  if (typeof form.requestSubmit === 'function') {
    form.requestSubmit();
    return;
  }
  const button = form.ownerDocument.createElement('button');
  button.type = 'submit';
  button.hidden = true;
  form.append(button);
  button.click();
  button.remove();
};

/**
 * Focuses the input with the caret after the last character, where typing continues the code.
 * @internal
 */
export const focusAtEnd = (input: HTMLInputElement, controller: OtpController): void => {
  input.focus();
  const end = input.value.length;
  input.setSelectionRange(end, end);
  // The `select` event that follows is asynchronous; the controller must know the caret now.
  const { length } = controller.getSnapshot().options;
  controller.setSelection({ start: length, end: length });
};

/**
 * Headless one-time code input: owns the controller and binds it to your `<input>`.
 * Spread `rootProps` on a container and `inputProps` on the input, and render `slots` however you
 * like. The input must be rendered whenever the component that calls the hook is mounted.
 *
 * Controlled (`value` + `onChange`) and uncontrolled (`defaultValue`) use work as in React
 * inputs. Props reach the controller after every commit, never during render, so callbacks may
 * change identity freely and `onChange` may set state. When controlled, set `value` synchronously
 * in `onChange`: an edit the next render does not confirm is reverted, and `onComplete` (with
 * `autoSubmit`) fires only once the parent's `value` confirms the complete code.
 *
 * @example
 * ```tsx
 * const otp = useOtp({ length: 6, onComplete: verify });
 * return (
 *   <div {...otp.rootProps} className="flex gap-2">
 *     {otp.slots.map((slot) => (
 *       <div key={slot.index} aria-hidden="true" className={slot.isActive ? 'ring' : ''}>
 *         {slot.char}
 *       </div>
 *     ))}
 *     <input {...otp.inputProps} aria-label="Verification code" />
 *   </div>
 * );
 * ```
 */
export function useOtp(options: UseOtpOptions): UseOtpResult {
  const {
    length,
    charset,
    casing,
    groups,
    value,
    defaultValue,
    onChange,
    onComplete,
    autoComplete = 'one-time-code',
    inputMode = defaultInputMode(charset),
    autoSubmit = false,
    direction = 'ltr',
  } = options;
  const inputRef = useRef<HTMLInputElement>(null);
  // The code `autoSubmit` submitted last, so Enter right after it does not submit it again.
  const submitted = useRef<string | null>(null);
  // Every key is present on purpose: for `update()`, a key set to `undefined` restores its default
  // (and `value: undefined` means uncontrolled).
  const controllerOptions: OtpControllerOptions = {
    length,
    charset,
    casing,
    groups,
    value,
    defaultValue,
    onChange,
    onComplete: autoSubmit
      ? (code) => {
          onComplete?.(code);
          const form = inputRef.current?.form;
          if (!form) return;
          submitted.current = code;
          submitForm(form);
        }
      : onComplete,
  };
  const latest = useRef(controllerOptions);
  const [controller, setController] = useState(() => createOtpController(controllerOptions));
  const destroyed = useRef<OtpController | null>(null);
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  // Props reach the controller after every commit, never during render. `update()` never calls
  // onChange and notifies only on real changes (options are compared structurally), so fresh
  // literals and new callback identities cost nothing and never resubscribe. In controlled mode it
  // reverts an optimistic edit the parent did not accept, and fires the `onComplete` of an edit
  // the parent's `value` confirms: the edit re-rendered this component through the store
  // subscription, together with the parent's state update.
  useLayoutEffect(() => {
    latest.current = controllerOptions;
    controller.update(controllerOptions);
  });

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || destroyed.current === controller) return;
    restoreStyle(input, INPUT_STYLE);
    const root = input.closest<HTMLElement>('[data-otp-root]');
    if (root) restoreStyle(root, ROOT_STYLE);
    // Implicit submission: Enter right after the last character would submit the code that
    // `autoSubmit` has just submitted a second time.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || event.isComposing) return;
      if (submitted.current === controller.getSnapshot().value) event.preventDefault();
    };
    input.addEventListener('keydown', onKeyDown);
    const detach = attachOtpInput(input, controller, { autoComplete, inputMode });
    return () => {
      input.removeEventListener('keydown', onKeyDown);
      detach();
    };
  }, [controller, autoComplete, inputMode]);

  // The controller is destroyed when the effects are cleaned up, so nothing is delivered after
  // unmount. React also cleans up and re-runs the effects of components it keeps (StrictMode in
  // development, `<Activity>`): a destroyed controller is then replaced by a fresh one holding the
  // last value instead of staying dead.
  useLayoutEffect(() => {
    if (destroyed.current === controller) {
      const { value: last } = controller.getSnapshot();
      setController(createOtpController({ ...latest.current, defaultValue: last }));
      return;
    }
    return () => {
      destroyed.current = controller;
      controller.destroy();
    };
  }, [controller]);

  return {
    controller,
    snapshot,
    slots: snapshot.slots,
    inputRef,
    rootProps: {
      'data-otp-root': '',
      dir: direction === 'auto' ? undefined : direction,
      'data-complete': snapshot.isComplete ? '' : undefined,
      style: ROOT_STYLE,
      onMouseDown: (event) => {
        const input = inputRef.current;
        if (!input || input.disabled || event.button !== 0 || event.target === input) return;
        // Keeps the focus from moving to the pressed element (or the body) first.
        event.preventDefault();
        focusAtEnd(input, controller);
      },
    },
    inputProps: {
      ref: inputRef,
      type: 'text',
      autoComplete,
      inputMode,
      'data-otp-input': '',
      style: INPUT_STYLE,
    },
  };
}
