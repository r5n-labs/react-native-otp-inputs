import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import {
  brokenImports,
  entryPoints,
  exportNames,
  installPath,
  listFiles,
  missingDirectives,
  parityDifferences,
  readTree,
  relativeImports,
} from './entries.ts';

describe('entryPoints', () => {
  const manifest = {
    exports: {
      '.': {
        import: { types: './dist/index.d.ts', default: './dist/index.js' },
        require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
      },
      './dom': {
        import: { types: './dist/dom.d.ts', default: './dist/dom.js' },
        require: { types: './dist/dom.d.cts', default: './dist/dom.cjs' },
      },
      './package.json': './package.json',
    },
  };

  it('lists the JavaScript behind import and require, with the specifier a consumer writes', () => {
    assert.deepEqual(entryPoints('@acme/core', manifest), [
      { specifier: '@acme/core', format: 'esm', file: 'dist/index.js' },
      { specifier: '@acme/core', format: 'cjs', file: 'dist/index.cjs' },
      { specifier: '@acme/core/dom', format: 'esm', file: 'dist/dom.js' },
      { specifier: '@acme/core/dom', format: 'cjs', file: 'dist/dom.cjs' },
    ]);
  });

  it('skips sources, declarations, JSON and conditions that name neither format', () => {
    assert.deepEqual(
      entryPoints('acme', {
        exports: {
          '.': {
            source: './src/index.ts',
            default: './lib/index.js',
            import: { types: './lib/index.d.ts', default: './lib/module/index.js' },
          },
          './data': { require: './data.json' },
        },
      }),
      [{ specifier: 'acme', format: 'esm', file: 'lib/module/index.js' }],
    );
    assert.deepEqual(entryPoints('acme', {}), []);
  });
});

describe('relativeImports', () => {
  it('finds imports, re-exports and requires of relative modules, and nothing else', () => {
    const code = [
      'import a from "./a.js";',
      'export { b } from "../b.js";',
      'export * from "./c.js";',
      'import "react";',
      'const d = require("./d.js");',
      'import("./e.js");',
      'const text = "./not-an-import.js";',
    ].join('\n');
    assert.deepEqual([...relativeImports(code)].sort(), [
      '../b.js',
      './a.js',
      './c.js',
      './d.js',
      './e.js',
    ]);
  });
});

describe('brokenImports', () => {
  it('reports a relative import that names no file of the package', () => {
    const files = new Map([
      ['lib/index.js', 'import { a } from "./a.js"; import { b } from "./b";'],
      ['lib/a.js', 'export const a = 1;'],
      ['lib/deep/c.js', 'import { a } from "../a.js"; import "./missing.js";'],
      ['lib/index.d.ts', 'export {} from "./never-checked";'],
    ]);
    assert.deepEqual(brokenImports(files), [
      { file: 'lib/index.js', specifier: './b' },
      { file: 'lib/deep/c.js', specifier: './missing.js' },
    ]);
  });

  it('accepts a package whose imports all resolve', () => {
    assert.deepEqual(
      brokenImports(
        new Map([
          ['dist/index.cjs', 'module.exports = require("./chunk.cjs");'],
          ['dist/chunk.cjs', ''],
        ]),
      ),
      [],
    );
  });
});

describe('export names', () => {
  it('ignores default and the CommonJS marker, and sorts', () => {
    assert.deepEqual(exportNames({ b: 1, a: 2, default: 3, __esModule: true }), ['a', 'b']);
  });

  it('reports the names one format lacks', () => {
    assert.deepEqual(parityDifferences(['a', 'b'], ['b', 'c']), { onlyEsm: ['a'], onlyCjs: ['c'] });
    assert.deepEqual(parityDifferences(['a'], ['a']), { onlyEsm: [], onlyCjs: [] });
  });
});

describe('missingDirectives', () => {
  it('returns the directives of the source that the built file does not start with', () => {
    assert.deepEqual(missingDirectives("'use client';\nexport {};", '"use client";\nvar a;'), []);
    assert.deepEqual(missingDirectives("'use client';\nexport {};", 'var a;\n"use client";'), [
      'use client',
    ]);
    assert.deepEqual(missingDirectives('export {};', 'var a;'), []);
  });
});

describe('files on disk', () => {
  it('lists and reads a tree with relative paths', () => {
    const root = mkdtempSync(join(tmpdir(), 'r5n-entries-test-'));
    try {
      for (const [path, text] of [
        ['dist/index.js', 'a'],
        ['dist/deep/b.cjs', 'b'],
        ['package.json', '{}'],
      ] as const) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      }
      assert.deepEqual(listFiles(root), ['dist/deep/b.cjs', 'dist/index.js', 'package.json']);
      assert.equal(readTree(root).get('dist/deep/b.cjs'), 'b');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('installs a scoped package under node_modules/@scope/name', () => {
    assert.equal(installPath('/tmp/c', '@acme/core'), '/tmp/c/node_modules/@acme/core');
    assert.equal(installPath('/tmp/c', 'plain'), '/tmp/c/node_modules/plain');
  });
});
