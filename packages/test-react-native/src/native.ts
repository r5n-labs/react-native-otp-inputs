/**
 * The "native side" of the `react-native` test double (`./react-native.ts`): what the operating
 * system would hold, and the hooks that let a test drive it. Kept apart from the double so the
 * double exposes only members that React Native itself has (`./conformance.ts` checks them).
 */
import type { AppStateStatus } from 'react-native';

/** Listener of an `AppState` event: `change` passes the new status, `focus` and `blur` pass nothing. */
export type AppStateListener = (status?: AppStateStatus) => void;

/** Event name -> listeners that are subscribed right now (a removed subscription is gone). */
export const appStateListeners = new Map<string, Set<AppStateListener>>();

const resets: (() => void)[] = [];

/** Registers how a part of the double returns to its initial state before every test. */
export const onReset = (reset: () => void): void => {
  resets.push(reset);
};

/** Returns the double to its initial state: no listeners, fresh spies, the iOS light defaults. */
export const resetNative = (): void => {
  appStateListeners.clear();
  for (const reset of resets) reset();
};

/**
 * Delivers an `AppState` event to the listeners that are subscribed now, as the app would receive
 * it: `change` carries the new status, `focus` (Android only) carries nothing. Call it inside `act`.
 */
export const emitAppState = (event: 'change' | 'focus' | 'blur', status?: AppStateStatus): void => {
  for (const listener of [...(appStateListeners.get(event) ?? [])]) listener(status);
};
