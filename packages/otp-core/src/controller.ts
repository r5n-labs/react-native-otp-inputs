import { codePointLength, sanitize, select, toChars } from './chars';
import { extractCode, isBare, wholeCode } from './extract';
import { applyInput } from './input';
import {
  configError,
  type OtpOptions,
  type ResolvedOtpOptions,
  resolve,
  sameOptions,
} from './options';
import { getSlots, reuseSlots } from './slots';
import type { OtpSelection, OtpSnapshot } from './types';

/** Options of {@link createOtpController}. */
export interface OtpControllerOptions extends OtpOptions {
  /**
   * Controlled value. While set, the adapter reports every parent value through `update()`;
   * user edits are applied optimistically and reverted by the next `update()` if the parent
   * keeps its value. Update the parent's state synchronously inside `onChange`.
   *
   * `onComplete` waits for the parent's answer to an edit that produced a complete value:
   * - the parent reports that value: `onComplete(value)`, after the state is committed;
   * - the parent reports another complete value that is not the value before the edit (it
   *   normalised the input, such as `value.toUpperCase()`): `onComplete(reported)`, once; unless
   *   an earlier edit since the parent last answered also produced a complete value, which the
   *   report could answer instead, when only an exact report confirms;
   * - the parent reports the value before the edit, an incomplete value or `undefined`, or the
   *   value changes again first: dropped;
   * - a report that repeats the previous report (a stale re-render) is no answer: the cells
   *   revert, and the completion stays pending.
   */
  value?: string | undefined;
  /** Initial value when uncontrolled. Never fires callbacks. */
  defaultValue?: string | undefined;
  /** Called once per user-visible change of the value, after the state is committed. */
  onChange?: ((value: string) => void) | undefined;
  /**
   * Called right after `onChange` whenever a user action or a non-silent `setValue` produces a
   * different complete value, including when one complete code is edited into another. While
   * controlled, called instead when the parent accepts that value (as is or normalised) through
   * `update({ value })`; see `value`.
   */
  onComplete?: ((value: string) => void) | undefined;
}

/** Options of `OtpController.setValue`. */
export interface OtpSetValueOptions {
  /** Do not call `onChange`/`onComplete`. Subscribers are still notified. */
  silent?: boolean | undefined;
}

/**
 * Closure-based store holding the state of one code input. Methods do not use `this`, so they can
 * be passed around unbound (`useSyncExternalStore(controller.subscribe, controller.getSnapshot)`).
 *
 * Delivery order for one change: the state is committed, subscribers are notified, then
 * `onChange`, then `onComplete`. Changes made from inside a listener or callback are queued and
 * delivered afterwards, in order. If a listener or callback throws, the state stays committed,
 * the remaining listeners and callbacks still run, and the first error is rethrown synchronously
 * to the caller of the method that caused the change.
 */
export interface OtpController {
  /** Current snapshot; the same object until something changes. */
  getSnapshot(): OtpSnapshot;
  /** Registers a listener called after every state change. Returns an idempotent unsubscribe. */
  subscribe(listener: () => void): () => void;
  /**
   * The one entry point for native input events (typing, deletion, paste, autofill, IME commit):
   * pass the full text of the native field and, when known, its selection after the edit
   * (code points). See `applyInput`.
   */
  input(rawText: string, selection?: OtpSelection): void;
  /**
   * Sets the value programmatically and moves the caret to its end. `''` clears. An SMS body can
   * be passed as is: the code `extractCode` finds is set. Otherwise only a bare code is set (valid
   * characters, spaces and separators: `'12'`, `'123 456'`), and any other text, such as an error
   * message from an SMS listener, is ignored: the value stays, and no callback fires. Fires
   * `onChange`/`onComplete` unless `silent`.
   */
  setValue(value: string, options?: OtpSetValueOptions): void;
  /** `setValue('')`: a user-visible change that fires `onChange`. */
  clear(): void;
  /** Stores the native selection (code points; clamped and ordered). */
  setSelection(selection: OtpSelection): void;
  /**
   * Stores whether the native input has focus; slots are active only while it does.
   *
   * @throws TypeError when `isFocused` is not a boolean.
   */
  setFocused(isFocused: boolean): void;
  /**
   * Reconciles props from an adapter. Keys that are present replace the current ones and a key
   * set to `undefined` restores its default (`value: undefined` means uncontrolled). Changing
   * `length`, `charset`, `casing` or `groups` re-sanitises the value. A present `value` replaces
   * the current value when they differ. Never calls `onChange`. Calls `onComplete` only to
   * answer a pending controlled completion: when `value` accepts the complete value of the last
   * user edit or non-silent `setValue`, as is or normalised (see `OtpControllerOptions.value`).
   * `defaultValue` is read only at creation.
   *
   * @throws RangeError | TypeError for invalid options, leaving the state untouched.
   */
  update(options: Partial<OtpControllerOptions>): void;
  /** Drops listeners and pending callbacks; later calls are no-ops and the last snapshot stays readable. */
  destroy(): void;
}

const OPTION_KEYS = ['length', 'charset', 'casing', 'groups'] as const;

/**
 * Resolves `setValue` text (C:S3-3): `''` clears; a whole code (see `wholeCode`) is set; a bare
 * partial code ("12", "12-3") is set; anything else (an error message, a text without a code) is
 * ignored and gives `null`.
 */
const fromText = (text: string, options: ResolvedOtpOptions): string | null => {
  const fn = 'setValue';
  const chars = toChars(text, options, fn, 2 * options.length + 1);
  const code =
    wholeCode(text, chars, options, fn) ??
    (chars.length < options.length && isBare(text, options, fn) ? chars : null);
  return text !== '' && chars.length === 0 ? null : (code?.join('') ?? null);
};

/** Resolves a parent or initial value: extract a code from long text, else sanitise. */
const incoming = (
  raw: unknown,
  options: ResolvedOtpOptions,
  fn: string,
  option: string,
): string => {
  if (typeof raw !== 'string') throw configError(fn, option, 'be a string', raw);
  return (
    (codePointLength(raw) > options.length && extractCode(raw, options)) || sanitize(raw, options)
  );
};

const atEnd = (value: string): OtpSelection => {
  const length = codePointLength(value);
  return select(length, length, length);
};

const snapshotOf = (
  value: string,
  selection: OtpSelection,
  isFocused: boolean,
  options: ResolvedOtpOptions,
  previous: OtpSnapshot | undefined,
): OtpSnapshot =>
  Object.freeze({
    value,
    selection:
      previous &&
      previous.selection.start === selection.start &&
      previous.selection.end === selection.end
        ? previous.selection
        : selection,
    isFocused,
    isComplete: codePointLength(value) === options.length,
    slots: reuseSlots(previous?.slots ?? [], getSlots(value, selection, isFocused, options)),
    options,
  });

/**
 * Creates the store behind every adapter.
 *
 * @throws RangeError | TypeError for invalid options (see `resolveOptions`) or a non-string
 * `value`/`defaultValue`.
 *
 * @example
 * ```ts
 * const otp = createOtpController({ length: 6, onComplete: (code) => verify(code) });
 * const stop = otp.subscribe(() => render(otp.getSnapshot()));
 * otp.input('123456'); // render() runs once, then onChange('123456'), then onComplete('123456')
 * stop();
 * ```
 */
export function createOtpController(options: OtpControllerOptions): OtpController {
  const fn = 'createOtpController';
  let props: OtpControllerOptions = { ...options };
  const resolved = resolve(props, fn);
  const initial =
    props.value === undefined && props.defaultValue === undefined
      ? ''
      : incoming(
          props.value ?? props.defaultValue,
          resolved,
          fn,
          props.value === undefined ? 'defaultValue' : 'value',
        );
  let snapshot = snapshotOf(initial, atEnd(initial), false, resolved, undefined);
  const listeners = new Set<() => void>();
  const queue: (() => void)[] = [];
  let flushing = false;
  let destroyed = false;
  /** Controlled mode: the complete value whose `onComplete` waits for the parent's `update`. */
  let unconfirmed: string | undefined;
  /**
   * The value before the edit that produced `unconfirmed`, when no earlier edit since the parent
   * last answered produced a complete value; otherwise `undefined`, and only an exact report
   * confirms.
   */
  let base: string | undefined;
  /**
   * An edit since the parent last answered (a report that was not stale) produced a complete
   * value. The parent may hold that value, so a complete report is no longer proof that it
   * answered the latest edit. Incomplete edits do not count: a parent that kept or normalised one
   * cannot hold a complete value for it.
   */
  let completed = false;
  /** The last value the parent reported (`update({ value })`, or the initial controlled value). */
  let reported = props.value === undefined ? undefined : initial;

  const flush = (): void => {
    if (flushing) return;
    flushing = true;
    let failure: { error: unknown } | undefined;
    for (const task of queue) {
      if (destroyed) break;
      try {
        task();
      } catch (error) {
        failure ??= { error };
      }
    }
    queue.length = 0;
    flushing = false;
    if (failure) throw failure.error;
  };

  const commit = (
    value: string,
    selection: OtpSelection,
    isFocused: boolean,
    options: ResolvedOtpOptions,
    notify: boolean,
    pending?: string,
  ): void => {
    const previous = snapshot;
    if (
      value === previous.value &&
      selection.start === previous.selection.start &&
      selection.end === previous.selection.end &&
      isFocused === previous.isFocused &&
      options === previous.options
    ) {
      return;
    }
    snapshot = snapshotOf(value, selection, isFocused, options, previous);
    for (const listener of listeners) {
      queue.push(() => {
        if (listeners.has(listener)) listener();
      });
    }
    const { onChange, onComplete } = props;
    const changed = value !== previous.value;
    // A change drops a completion waiting for the parent, unless `update` keeps it (`pending`).
    if (changed) unconfirmed = pending;
    if (notify && changed) {
      if (onChange) queue.push(() => onChange(value));
      if (snapshot.isComplete && props.value !== undefined) {
        unconfirmed = value;
        base = completed ? undefined : previous.value;
        completed = true;
      } else if (onComplete && snapshot.isComplete) queue.push(() => onComplete(value));
    }
    flush();
  };

  const setValue = (value: string, notify: boolean): void => {
    if (destroyed) return;
    if (typeof value !== 'string') throw configError('setValue', 'value', 'be a string', value);
    const next = fromText(value, snapshot.options);
    if (next !== null) commit(next, atEnd(next), snapshot.isFocused, snapshot.options, notify);
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      if (destroyed) return () => {};
      const entry = (): void => listener();
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    input: (rawText, selection) => {
      if (destroyed) return;
      const next = applyInput(snapshot, rawText, selection, snapshot.options);
      commit(next.value, next.selection, snapshot.isFocused, snapshot.options, true);
    },
    setValue: (value, setOptions) => setValue(value, setOptions?.silent !== true),
    clear: () => setValue('', true),
    setSelection: ({ start, end }) => {
      if (destroyed) return;
      const max = codePointLength(snapshot.value);
      commit(snapshot.value, select(start, end, max), snapshot.isFocused, snapshot.options, false);
    },
    setFocused: (isFocused) => {
      if (destroyed) return;
      if (typeof isFocused !== 'boolean') {
        throw configError('setFocused', 'isFocused', 'be a boolean', isFocused);
      }
      commit(snapshot.value, snapshot.selection, isFocused, snapshot.options, false);
    },
    update: (partial) => {
      if (destroyed) return;
      const merged: OtpControllerOptions = { ...props, ...partial };
      const next = OPTION_KEYS.some((key) => key in partial)
        ? resolve(merged, 'update')
        : snapshot.options;
      const options = sameOptions(next, snapshot.options) ? snapshot.options : next;
      const reportsValue = 'value' in partial;
      const external =
        reportsValue && partial.value !== undefined
          ? incoming(partial.value, options, 'update', 'value')
          : undefined;
      // A report that repeats the previous one is stale (an adapter re-rendered the input with the
      // old prop before the parent's own update arrived, as React does for a parent that updates
      // inside a transition): it answers nothing, though the revert below still applies. Any other
      // report settles a pending completion: the same value confirms it; another complete value,
      // not the one before the edit, confirms it normalised (the parent upper-cased or stripped
      // it); anything else drops it.
      const answers = reportsValue && external !== reported;
      const confirmed =
        external === unconfirmed
          ? unconfirmed
          : answers &&
              unconfirmed !== undefined &&
              base !== undefined &&
              external !== base &&
              codePointLength(external ?? '') === options.length
            ? external
            : undefined;
      const settles = answers || confirmed !== undefined;
      const pending = settles ? undefined : unconfirmed;
      if (settles) completed = false;
      if (reportsValue) reported = external;
      unconfirmed = pending;
      props = merged;
      const value = external ?? sanitize(snapshot.value, options);
      const selection =
        value === snapshot.value
          ? snapshot.selection
          : external === undefined
            ? select(snapshot.selection.start, snapshot.selection.end, codePointLength(value))
            : atEnd(value);
      commit(value, selection, snapshot.isFocused, options, false, pending);
      const { onComplete } = merged;
      if (confirmed !== undefined && onComplete) {
        queue.push(() => onComplete(confirmed));
        flush();
      }
    },
    destroy: () => {
      destroyed = true;
      listeners.clear();
    },
  };
}
