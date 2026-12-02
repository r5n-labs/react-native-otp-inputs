import { act, screen } from '@testing-library/react-native';
import { StyleSheet, TextInput } from 'react-native';
import type { TestInstance } from 'test-renderer';

/** The hidden input of the instance rendered with `testID="otp"` (or another test ID). */
export const getInput = (testID = 'otp'): TestInstance => screen.getByTestId(testID);

/** Cells are hidden from screen readers, so default queries cannot see them (P4). */
export const getCell = (index: number, testID = 'otp'): TestInstance =>
  screen.getByTestId(`${testID}-cell-${index}`, { includeHiddenElements: true });

/**
 * Host children of `instance`. RNTL 14's renderer exposes host elements only, while RNTL 13's
 * `react-test-renderer` (the React 18 floor) also lists composite components such as `Text` and
 * memoised cells; looking through them keeps these helpers independent of the tree's shape.
 */
export const hostChildren = (instance: TestInstance): TestInstance[] =>
  instance.children.flatMap((child) =>
    typeof child === 'string' ? [] : typeof child.type === 'string' ? [child] : hostChildren(child),
  );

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
 * The Jest preset's `TextInput` mock has no `setSelection`; React Native's real instance does.
 * Adds a spy for the duration of a test.
 */
export const mockSetSelection = (): jest.Mock => {
  const spy = jest.fn();
  Object.assign(mockedInput, { setSelection: spy });
  return spy;
};

export const removeSetSelection = (): void => {
  Reflect.deleteProperty(mockedInput, 'setSelection');
};

/** Prototype of the mocked native input: its `focus`/`blur`/`isFocused` spies are shared by every instance. */
export const mockedInput = (
  TextInput as unknown as {
    prototype: { focus: jest.Mock; blur: jest.Mock; isFocused: jest.Mock };
  }
).prototype;
