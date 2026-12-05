import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Static guard for the "never again" list (G10, issues matrix #302, C:S4-7): APIs that broke v7 or
 * no longer exist in current React Native. A source scan is the cheapest check that fails as soon
 * as one comes back, whatever the call site looks like.
 */
const SOURCE = join(__dirname, '..');

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

const files = sourceFiles(SOURCE).map((path) => ({
  name: relative(SOURCE, path),
  // Comments may name the APIs to explain why they are absent.
  code: readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, ''),
}));

test('the source scan sees the package sources', () => {
  expect(files.map(({ name }) => name)).toEqual(
    expect.arrayContaining(['OtpInput.tsx', 'useOtpInput.ts', 'clipboard.ts', 'legacy.tsx']),
  );
});

test.each([
  ['setNativeProps', /\bsetNativeProps\b/],
  ['StyleSheet.absoluteFillObject (removed in React Native 0.88)', /\babsoluteFill(Object)?\b/],
  ['InteractionManager', /\bInteractionManager\b/],
  ['deep react-native imports', /from ['"]react-native\//],
  ['onKeyPress logic', /\bonKeyPress\b/],
  ['clipboard writes', /\bsetString\b/],
  ['import of a clipboard package (#321)', /from ['"][^.'"][^'"]*clipboard/i],
  ['console.log', /\bconsole\.log\b/],
])('no %s in the sources (G10, C:S4-7)', (_, pattern) => {
  expect(files.filter(({ code }) => pattern.test(code)).map(({ name }) => name)).toEqual([]);
});

test('only the legacy wrapper dismisses the keyboard (G5, C:S4-7)', () => {
  expect(
    files.filter(({ code }) => /\bKeyboard\.dismiss\b/.test(code)).map(({ name }) => name),
  ).toEqual(['legacy.tsx']);
});
