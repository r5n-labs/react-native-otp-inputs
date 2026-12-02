import { extractCode, type OtpController } from '@r5n/otp-core';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import type { OtpClipboardProvider } from './types';
import { isDestroyed } from './useOtpController';

const usable = (provider: false | OtpClipboardProvider | undefined) =>
  provider && typeof provider.getString === 'function' ? provider : undefined;

const describe = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/**
 * Reads the clipboard text through the provider; `''` when `hasString` reports no text. Async, so
 * a provider that throws synchronously (a missing native module, #269) becomes a rejection.
 */
const readClipboard = async (provider: OtpClipboardProvider): Promise<string> => {
  if (provider.hasString && !(await provider.hasString())) return '';
  const text = await provider.getString();
  return typeof text === 'string' ? text : '';
};

/**
 * What clipboard autofill remembers while it is enabled. It outlives one run, so a controller
 * replaced by revival (StrictMode, `<Activity>`) keeps the baseline and the strings already
 * considered (C:S3-1); switching autofill off forgets it.
 */
interface ClipboardMemory {
  /** The clipboard text when autofill was enabled; `undefined` until the first read settles. */
  baseline: string | undefined;
  /** Strings already considered: each is applied at most once (#132). */
  readonly seen: Set<string>;
  warned: boolean;
  /** The read in flight. A newer read supersedes it once it is older than the timeout. */
  read: { readonly id: number; readonly startedAt: number } | undefined;
  reads: number;
}

const newMemory = (): ClipboardMemory => ({
  baseline: undefined,
  seen: new Set(),
  warned: false,
  read: undefined,
  reads: 0,
});

/** A read that has not settled after this long (or `intervalMs`, if longer) is abandoned (C:S4-1). */
const READ_TIMEOUT_MS = 5000;

/**
 * Delay of the one follow-up look after a read at focus or on return to the foreground found
 * nothing. iOS can report an empty clipboard (`hasString` false) while it is still presenting the
 * keyboard, and the text a moment later (D:#2).
 */
const FOLLOW_UP_MS = 800;

/** What started a check. Only `focus` and `foreground` get a follow-up; a follow-up gets none. */
type Trigger = 'start' | 'focus' | 'foreground' | 'interval' | 'follow-up';

/** One development warning per input for clipboard problems; autofill keeps running. */
const warnOnce = (memory: ClipboardMemory, message: string): void => {
  if (memory.warned) return;
  memory.warned = true;
  console.warn(`react-native-otp-inputs: ${message}`);
};

/**
 * Starts clipboard autofill for one controller and returns its disposer (orchestrator decision
 * G3, `rn-platform.md` Q4).
 *
 * - The first successful read is the **baseline**: whatever was on the clipboard when autofill was
 *   enabled (typically the previous code, #259) is never applied.
 * - Later reads happen on focus, when the app returns to the foreground, on Android when the app's
 *   window gets focus back (the notification shade closes, where users copy SMS codes), and every
 *   `intervalMs` when given; only while the input is focused and incomplete, one read at a time, so
 *   triggers that fire together share one read.
 * - A read at focus or on return to the foreground that finds nothing is not trusted: one
 *   follow-up check runs `FOLLOW_UP_MS` later, cancelled by blur, disposal or the next trigger. It
 *   is not polling: the follow-up never schedules another (D:#2).
 * - A clipboard string is considered once: it is applied only if `extractCode` finds a code, and
 *   never again afterwards, even after the user edits the value (#132).
 * - Provider failures are swallowed (one development warning); nothing is applied after disposal,
 *   so a read that resolves after unmount changes nothing. The clipboard is never written to.
 */
const startClipboardAutofill = (
  controller: OtpController,
  getProvider: () => OtpClipboardProvider | undefined,
  intervalMs: number | undefined,
  memory: ClipboardMemory,
): (() => void) => {
  let stopped = false;
  const timeout = Math.max(intervalMs ?? 0, READ_TIMEOUT_MS);
  let followUp: ReturnType<typeof setTimeout> | undefined;
  const cancelFollowUp = (): void => {
    if (followUp === undefined) return;
    clearTimeout(followUp);
    followUp = undefined;
  };

  const apply = (text: string): void => {
    const { value, isComplete, options } = controller.getSnapshot();
    // A complete value is left alone and the text is not consumed: it can still apply after the
    // user clears a wrong code.
    if (text === memory.baseline || memory.seen.has(text) || isComplete) return;
    memory.seen.add(text);
    const code = extractCode(text, options);
    if (code === null || code === value) return;
    try {
      controller.setValue(code);
    } catch (error) {
      // A consumer callback threw. Report it like an error thrown in an event handler instead of
      // an unhandled promise rejection (C:S4-2).
      setTimeout(() => {
        throw error;
      }, 0);
    }
  };

  const check = (trigger: Trigger): void => {
    if (trigger !== 'follow-up') cancelFollowUp();
    const provider = getProvider();
    if (stopped || !provider) return;
    const { isFocused, isComplete } = controller.getSnapshot();
    if (memory.baseline !== undefined && (!isFocused || isComplete)) return;
    const now = Date.now();
    if (memory.read !== undefined) {
      if (now - memory.read.startedAt < timeout) return;
      if (__DEV__) {
        warnOnce(
          memory,
          `a clipboardAutofill read did not settle within ${timeout} ms; its result will be ` +
            'ignored and a new read starts.',
        );
      }
    }
    memory.reads += 1;
    const id = memory.reads;
    memory.read = { id, startedAt: now };
    readClipboard(provider).then(
      (text) => {
        if (memory.read?.id !== id) return;
        memory.read = undefined;
        if (memory.baseline === undefined) {
          memory.baseline = text;
          return;
        }
        if (stopped) return;
        const unknown = text === '' && (trigger === 'focus' || trigger === 'foreground');
        if (!unknown) {
          apply(text);
          return;
        }
        if (!controller.getSnapshot().isFocused) return;
        followUp = setTimeout(() => {
          followUp = undefined;
          check('follow-up');
        }, FOLLOW_UP_MS);
      },
      (error: unknown) => {
        if (memory.read?.id !== id) return;
        memory.read = undefined;
        if (__DEV__ && !stopped) {
          warnOnce(
            memory,
            `clipboardAutofill could not read the clipboard (${describe(error)}); this check is ` +
              'skipped and the next one reads again.',
          );
        }
      },
    );
  };

  let wasFocused = controller.getSnapshot().isFocused;
  const unsubscribe = controller.subscribe(() => {
    const { isFocused } = controller.getSnapshot();
    if (isFocused && !wasFocused) check('focus');
    if (!isFocused && wasFocused) cancelFollowUp();
    wasFocused = isFocused;
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') check('foreground');
  });
  // Android only (React Native emits `focus` nowhere else): closing the notification shade after
  // "Copy code" changes neither the input's focus nor `AppState` (device-android finding 1).
  const windowFocus =
    Platform.OS === 'android'
      ? AppState.addEventListener('focus', () => check('foreground'))
      : undefined;
  const timer =
    intervalMs !== undefined && Number.isFinite(intervalMs) && intervalMs > 0
      ? setInterval(() => check('interval'), intervalMs)
      : undefined;
  check('start');

  return () => {
    stopped = true;
    cancelFollowUp();
    unsubscribe();
    appState.remove();
    windowFocus?.remove();
    if (timer !== undefined) clearInterval(timer);
  };
};

/**
 * Opt-in clipboard autofill (`clipboardAutofill`). The provider object may be a new literal on
 * every render. Enabling autofill takes a new baseline; changing `intervalMs` or replacing the
 * controller (revival) restarts the triggers but keeps what was read so far.
 */
export const useClipboardAutofill = (
  controller: OtpController,
  clipboardAutofill: false | OtpClipboardProvider | undefined,
): void => {
  const provider = usable(clipboardAutofill);
  const latest = useRef(provider);
  useLayoutEffect(() => {
    latest.current = provider;
  });
  const memory = useRef<ClipboardMemory | undefined>(undefined);
  const enabled = provider !== undefined;
  const intervalMs = provider?.intervalMs;
  useEffect(() => {
    if (!enabled) {
      memory.current = undefined;
      return;
    }
    // A destroyed controller is about to be replaced (C:S3-1): its replacement starts autofill.
    if (isDestroyed(controller)) return;
    memory.current ??= newMemory();
    return startClipboardAutofill(controller, () => latest.current, intervalMs, memory.current);
  }, [controller, enabled, intervalMs]);
};
