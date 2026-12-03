import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isScriptError } from './errors.ts';
import { parseR5n } from './r5n.ts';
import { parseSizeBudgets, parseSizeLimit } from './size-budget.ts';

const rejects = (value: unknown, ...fragments: readonly string[]): void => {
  assert.throws(
    () => parseSizeBudgets('@acme/widgets', value),
    (error: unknown) =>
      isScriptError(error) &&
      error._tag === 'WorkspaceInvalid' &&
      error.message.includes('@acme/widgets') &&
      fragments.every((fragment) => error.message.includes(fragment)),
  );
};

describe('parseSizeLimit', () => {
  it('reads bytes, kilobytes (1000 bytes, as size-limit counted) and megabytes', () => {
    assert.equal(parseSizeLimit('900 B'), 900);
    assert.equal(parseSizeLimit('4.4 kB'), 4400);
    assert.equal(parseSizeLimit('1.65kB'), 1650);
    assert.equal(parseSizeLimit('9.95 kB'), 9950);
    assert.equal(parseSizeLimit('2 MB'), 2_000_000);
    assert.equal(parseSizeLimit(' 3 kB '), 3000);
  });

  it('rejects text that is not a positive size', () => {
    for (const text of ['', '4.4', 'kB', '4.4 KB', '4.4 KiB', '-1 kB', '0 kB', '1e3 B', 'a kB']) {
      assert.equal(parseSizeLimit(text), undefined, text);
    }
  });
});

describe('parseSizeBudgets', () => {
  it('reads nothing as no budgets', () => {
    assert.deepEqual(parseSizeBudgets('@acme/widgets', undefined), []);
    assert.deepEqual(parseSizeBudgets('@acme/widgets', []), []);
  });

  it('reads a whole-file budget', () => {
    assert.deepEqual(
      parseSizeBudgets('@acme/widgets', [
        { name: 'all', entry: './dist/index.js', limit: '4.4 kB' },
      ]),
      [
        {
          name: 'all',
          entries: [{ file: 'dist/index.js' }],
          limit: 4400,
          limitText: '4.4 kB',
          include: [],
        },
      ],
    );
  });

  it('reads files with named exports, several files and included packages', () => {
    const [budget] = parseSizeBudgets('@acme/widgets', [
      {
        name: 'tree shaking',
        entry: [
          { file: 'dist/index.js', exports: ['createThing'] },
          'dist/dom.js',
          { file: 'dist/more.js' },
        ],
        include: ['@acme/core'],
        limit: '5 kB',
      },
    ]);
    assert.deepEqual(budget?.entries, [
      { file: 'dist/index.js', exports: ['createThing'] },
      { file: 'dist/dom.js' },
      { file: 'dist/more.js' },
    ]);
    assert.deepEqual(budget?.include, ['@acme/core']);
  });

  it('rejects a block that is not a list of well-formed budgets, naming the package', () => {
    rejects({}, 'must be an array');
    rejects(['x'], 'r5n.size[0] must be an object');
    rejects([{ entry: 'a.js', limit: '1 kB' }], 'r5n.size[0].name');
    rejects([{ name: 'a', limit: '1 kB' }], 'r5n.size[0].entry');
    rejects([{ name: 'a', entry: 'a.js' }], 'r5n.size[0].limit', 'undefined');
    rejects([{ name: 'a', entry: 'a.js', limit: 'big' }], 'r5n.size[0].limit', 'big');
    rejects([{ name: 'a', entry: 'a.js', limit: '1 kB', extra: 1 }], 'unknown keys: extra');
    rejects([{ name: 'a', entry: [], limit: '1 kB' }], 'must not be an empty list');
    rejects([{ name: 'a', entry: '', limit: '1 kB' }], 'non-empty path');
    rejects([{ name: 'a', entry: '../a.js', limit: '1 kB' }], 'inside the package');
    rejects([{ name: 'a', entry: '/abs/a.js', limit: '1 kB' }], 'inside the package');
    rejects([{ name: 'a', entry: [{ file: 'a.js', x: 1 }], limit: '1 kB' }], 'unknown keys: x');
    rejects([{ name: 'a', entry: [{ file: 'a.js', exports: [] }], limit: '1 kB' }], 'exports');
    rejects(
      [{ name: 'a', entry: [{ file: 'a.js', exports: ['not valid'] }], limit: '1 kB' }],
      'identifier',
    );
    rejects([{ name: 'a', entry: [7], limit: '1 kB' }], 'file path or an object');
    rejects([{ name: 'a', entry: 'a.js', limit: '1 kB', include: 'core' }], 'include');
    rejects([{ name: 'a', entry: 'a.js', limit: '1 kB', include: [''] }], 'include');
  });

  it('rejects two budgets with the same name', () => {
    rejects(
      [
        { name: 'a', entry: 'a.js', limit: '1 kB' },
        { name: 'a', entry: 'b.js', limit: '1 kB' },
      ],
      'r5n.size[1].name is used twice: a',
    );
  });
});

describe('parseR5n with a size block', () => {
  it('keeps the budgets, and leaves the block out when there are none', () => {
    const withSize = parseR5n('@acme/widgets', {
      product: 'widgets',
      kind: 'headless',
      size: [{ name: 'all', entry: 'dist/index.js', limit: '1 kB' }],
    });
    assert.equal(withSize.size?.[0]?.limit, 1000);
    assert.equal(
      'size' in parseR5n('@acme/widgets', { product: 'widgets', kind: 'headless' }),
      false,
    );
  });

  it('fails the workspace read on a malformed budget', () => {
    assert.throws(
      () =>
        parseR5n('@acme/widgets', { product: 'widgets', kind: 'headless', size: [{ name: 'a' }] }),
      /r5n\.size\[0\]/,
    );
  });
});
