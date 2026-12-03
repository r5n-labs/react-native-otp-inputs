/**
 * `@testing-library/react-native` as the tests import it.
 *
 * It is a CommonJS package that reassigns its `screen` export on every `render`. Bun binds the
 * named imports of a CommonJS module once, when it loads it, so `import { screen } from
 * '@testing-library/react-native'` stays on the "render has not been called" placeholder. Reading
 * the package's own `exports` object keeps `screen` live, and the proxy hands every property
 * access to whichever `screen` the last `render` installed.
 */
import type { screen as librariesScreen } from '@testing-library/react-native';
// Types only: makes the matchers of the library known to `expect` in every package that imports
// this file.
import './matchers';

const library =
  require('@testing-library/react-native') as typeof import('@testing-library/react-native');

export const { act, fireEvent, render, userEvent } = library;

export const screen = new Proxy({} as typeof librariesScreen, {
  get: (_target, property) => Reflect.get(library.screen, property),
});
