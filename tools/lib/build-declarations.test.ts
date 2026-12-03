import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  mapSpecifiers,
  rewriteDeclaration,
  type SpecifierContext,
  withExtension,
} from './build-declarations.ts';
import { isScriptError } from './errors.ts';

const context = (
  declarations: readonly string[],
  overrides: Partial<SpecifierContext> = {},
): SpecifierContext => ({
  directory: '.',
  extension: '.js',
  hasDeclaration: (path) => declarations.includes(path),
  file: 'dist/index.d.ts',
  ...overrides,
});

describe('mapSpecifiers', () => {
  it('maps the string after from, import and import(', () => {
    const text = [
      "import { a } from './a';",
      'export * from "./b";',
      "import './c';",
      "export type T = import('./d').D;",
    ].join('\n');
    const seen: string[] = [];
    const mapped = mapSpecifiers(text, (specifier) => {
      seen.push(specifier);
      return `${specifier}.js`;
    });
    assert.deepEqual(seen, ['./a', './b', './c', './d']);
    assert.equal(
      mapped,
      [
        "import { a } from './a.js';",
        'export * from "./b.js";',
        "import './c.js';",
        "export type T = import('./d.js').D;",
      ].join('\n'),
    );
  });

  it('never touches comments, other strings or template literals', () => {
    const text = [
      "/** @example import { a } from './a' */",
      "// import { b } from './b'",
      "export declare const label: 'from ./c';",
      'export type Path = `from ./d`;',
      "import { e } from './e';",
    ].join('\n');
    const seen: string[] = [];
    mapSpecifiers(text, (specifier) => {
      seen.push(specifier);
      return specifier;
    });
    assert.deepEqual(seen, ['./e']);
  });

  it('copes with an unterminated string', () => {
    assert.equal(
      mapSpecifiers("export const a = 'oops", (specifier) => specifier),
      "export const a = 'oops",
    );
  });
});

describe('withExtension', () => {
  it('adds the extension of the built module to a file', () => {
    assert.equal(withExtension('./chars', context(['chars'])), './chars.js');
    assert.equal(
      withExtension('./chars', context(['chars'], { extension: '.cjs' })),
      './chars.cjs',
    );
    assert.equal(
      withExtension('./chars', context(['chars'], { extension: '.mjs' })),
      './chars.mjs',
    );
  });

  it('resolves against the folder of the importing file', () => {
    assert.equal(
      withExtension('../shared/chars', context(['shared/chars'], { directory: 'ui' })),
      '../shared/chars.js',
    );
  });

  it('points a folder at its index', () => {
    assert.equal(withExtension('./slots', context(['slots/index'])), './slots/index.js');
    assert.equal(withExtension('./slots/', context(['slots/index'])), './slots/index.js');
  });

  it('leaves package specifiers, and specifiers that already name the built file, alone', () => {
    assert.equal(withExtension('react', context([])), 'react');
    assert.equal(withExtension('@r5n/otp-core/dom', context([])), '@r5n/otp-core/dom');
    assert.equal(withExtension('./chars.js', context(['chars'])), './chars.js');
  });

  it('leaves data files alone', () => {
    assert.equal(withExtension('./theme.json', context([])), './theme.json');
  });

  it('fails, naming the file and the specifier, when no declaration exists', () => {
    assert.throws(
      () => withExtension('./missing', context(['chars'])),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'BuildFailed' &&
        error.message.includes('./missing') &&
        error.message.includes('dist/index.d.ts'),
    );
    assert.throws(() => withExtension('./gone.js', context(['chars'])), /\.\/gone\.js/);
  });
});

describe('rewriteDeclaration', () => {
  it('rewrites a whole declaration file for CommonJS', () => {
    const text = [
      '/**',
      " * Docs mention `from './chars'` but that is a comment.",
      ' */',
      "export { isComplete } from './chars';",
      "import type { OtpController } from '@r5n/otp-core';",
      'export declare const value: number;',
    ].join('\n');
    const rewritten = rewriteDeclaration(text, context(['chars'], { extension: '.cjs' }));
    assert.match(rewritten, /from '\.\/chars\.cjs';/);
    assert.match(rewritten, /from '@r5n\/otp-core';/);
    assert.match(rewritten, /`from '\.\/chars'`/);
  });
});
