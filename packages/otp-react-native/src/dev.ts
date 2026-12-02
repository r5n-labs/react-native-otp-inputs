const warned = new Set<string>();

/**
 * Prints a development-only warning once per `key` for the lifetime of the app. Call it behind an
 * `if (__DEV__)` guard, so production builds drop the message text.
 */
export const warnOnce = (key: string, message: string): void => {
  if (!__DEV__ || warned.has(key)) return;
  warned.add(key);
  console.warn(`react-native-otp-inputs: ${message}`);
};

/** The keys of `props` from `forbidden` that are set (not `undefined`). */
export const forbiddenKeys = (
  props: object | undefined,
  forbidden: readonly string[],
): readonly string[] =>
  props === undefined
    ? []
    : forbidden.filter((key) => (props as Record<string, unknown>)[key] !== undefined);

/**
 * A copy of `props` without `keys`, or `props` itself when there is nothing to remove (so a stable
 * object keeps its identity for memoised children).
 */
export const withoutKeys = <T extends object>(
  props: T | undefined,
  keys: readonly string[],
): T | undefined => {
  if (props === undefined || keys.length === 0) return props;
  // Same object minus keys that the caller's type already excludes.
  return Object.fromEntries(Object.entries(props).filter(([key]) => !keys.includes(key))) as T;
};
