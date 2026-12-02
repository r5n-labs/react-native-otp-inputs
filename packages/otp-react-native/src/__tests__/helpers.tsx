import { test } from 'bun:test';
import { AppState, I18nManager, Platform, TextInput } from '@r5n/test-react-native/react-native';
import { act, screen } from '@r5n/test-react-native/testing-library';
import { StyleSheet } from 'react-native';
import type { TestInstance } from 'test-renderer';

/** The hidden input of the instance rendered with `testID="otp"` (or another test ID). */
export const getInput = (testID = 'otp'): TestInstance => screen.getByTestId(testID);

/** Cells are hidden from screen readers, so default queries cannot see them (P4). */
export const getCell = (index: number, testID = 'otp'): TestInstance =>
  screen.getByTestId(`${testID}-cell-${index}`, { includeHiddenElements: true });

/** Host children of `instance` (React Native Testing Library's renderer exposes hosts only). */
export const hostChildren = (instance: TestInstance): TestInstance[] =>
  instance.children.filter((child): child is TestInstance => typeof child !== 'string');

/** Host descendants of `instance` with the given host type, in render order. */
export const hostDescendants = (instance: TestInstance, type: string): TestInstance[] =>
  hostChildren(instance).flatMap((child) => [
    ...(child.type === type ? [child] : []),
    ...hostDescendants(child, type),
  ]);

/** The `Text` inside a default cell. */
export const getCellText = (index: number, testID = 'otp'): TestInstance => {
  const [text] = hostDescendants(getCell(index, testID), 'Text');
  if (text === undefined) throw new Error(`cell ${index} of ${testID} has no Text element`);
  return text;
};

/** The characters the cells show, in logical order. */
export const cellTexts = (length: number, testID = 'otp'): string[] =>
  Array.from({ length }, (_, index) =>
    getCellText(index, testID)
      .children.filter((child) => typeof child === 'string')
      .join(''),
  );

export const flatStyle = (instance: TestInstance): Record<string, unknown> =>
  StyleSheet.flatten(instance.props.style) ?? {};

/** Lets pending promises (clipboard reads) settle inside `act`. */
export const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });

/**
 * Prototype of the test double's native input: its `focus`, `blur`, `isFocused` and `setSelection`
 * spies are shared by every instance (`@r5n/test-react-native`).
 */
export const mockedInput = TextInput.prototype;

/** Makes `Platform.OS` read as `os` until the next test. */
export const setPlatform = (os: 'ios' | 'android' | 'web'): void => {
  Platform.OS = os;
};

/** Makes `I18nManager.isRTL` read as `isRTL` until the next test. */
export const setAppRtl = (isRTL: boolean): void => {
  I18nManager.isRTL = isRTL;
};

/**
 * `test.each` for rows with `%s` placeholders that print any value (`false`, `undefined`, `2.5`) as
 * Jest does: Bun's `%s` leaves a placeholder alone when the value is not a string, which would
 * rename the tests.
 */
export const eachRow =
  <Row extends readonly unknown[]>(rows: readonly Row[]) =>
  (
    title: string,
    run: (...row: { -readonly [Key in keyof Row]: Row[Key] }) => Promise<void> | void,
  ) => {
    for (const row of rows) {
      let next = 0;
      test(
        title.replace(/%s/g, () => String(row[next++])),
        () => run(...(row as { -readonly [Key in keyof Row]: Row[Key] })),
      );
    }
  };

/** The `AppState` subscriptions the library has made so far, with the spy of their `remove`. */
export const appStateSubscriptions = () =>
  AppState.addEventListener.mock.calls.flatMap(([type, listener], index) => {
    const result = AppState.addEventListener.mock.results[index];
    return result?.type === 'return' ? [{ type, listener, subscription: result.value }] : [];
  });

/** Switches the `__DEV__` global (true again before every test). */
export const setDev = (dev: boolean): void => {
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev;
};
