import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isScriptError } from './errors.ts';
import { peerRangesFor } from './floors.ts';
import { parseR5n, peerProblems } from './r5n.ts';

const rejects = (value: unknown, message: RegExp): void => {
  assert.throws(
    () => parseR5n('@acme/widgets', value),
    (error: unknown) =>
      isScriptError(error) && error._tag === 'WorkspaceInvalid' && message.test(error.message),
  );
};

describe('parseR5n', () => {
  it('reads a minimal block', () => {
    assert.deepEqual(parseR5n('@acme/widgets', { product: 'widgets', kind: 'react' }), {
      product: 'widgets',
      kind: 'react',
      flagship: false,
      tarballAllow: [],
    });
  });

  it('reads the flagship flag and tarball exceptions', () => {
    const block = parseR5n('@acme/widgets', {
      product: 'widgets',
      kind: 'react-native',
      flagship: true,
      tarball: { allow: [{ path: './src/**', reason: ' ships sources ' }] },
    });
    assert.equal(block.flagship, true);
    assert.deepEqual(block.tarballAllow, [{ path: 'src/**', reason: 'ships sources' }]);
  });

  it('reads "flagship": false as not a flagship, and accepts digits inside a product', () => {
    const block = parseR5n('@acme/widgets', { product: 'w2-ui', kind: 'react', flagship: false });
    assert.equal(block.flagship, false);
    assert.equal(block.product, 'w2-ui');
  });

  it('names the package in every error', () => {
    rejects({ product: 'widgets' }, /package=@acme\/widgets/);
  });

  const invalid: readonly (readonly [string, unknown, RegExp])[] = [
    ['a missing block', undefined, /must be an object/],
    ['an array', [], /must be an object/],
    [
      'an unknown key',
      { product: 'a', kind: 'react', flavour: 'x' },
      /unknown keys in "r5n": flavour/,
    ],
    ['a missing product', { kind: 'react' }, /r5n.product/],
    ['an upper-case product', { product: 'Widgets', kind: 'react' }, /r5n.product/],
    ['a product that starts with a digit', { product: '1widgets', kind: 'react' }, /r5n.product/],
    ['a product that ends with a dash', { product: 'widgets-', kind: 'react' }, /r5n.product/],
    ['a product with a double dash', { product: 'wid--gets', kind: 'react' }, /r5n.product/],
    [
      'an exception with a blank path',
      { product: 'w', kind: 'react', tarball: { allow: [{ path: '  ', reason: 'because' }] } },
      /path must be a non-empty glob/,
    ],
    [
      'a missing kind',
      { product: 'widgets' },
      /r5n.kind must be one of headless, react, react-native/,
    ],
    ['an unknown kind', { product: 'widgets', kind: 'vue' }, /r5n.kind/],
    ['a non-boolean flagship', { product: 'widgets', kind: 'react', flagship: 'yes' }, /flagship/],
    [
      'a tarball block that is not an object',
      { product: 'w', kind: 'react', tarball: [] },
      /r5n.tarball must be an object/,
    ],
    [
      'an unknown tarball key',
      { product: 'w', kind: 'react', tarball: { deny: [] } },
      /unknown keys: deny/,
    ],
    [
      'an allow list that is not an array',
      { product: 'w', kind: 'react', tarball: { allow: 'src' } },
      /must be an array/,
    ],
    [
      'an exception without a reason',
      { product: 'w', kind: 'react', tarball: { allow: [{ path: 'src' }] } },
      /reason must explain/,
    ],
    [
      'an exception with a blank reason',
      { product: 'w', kind: 'react', tarball: { allow: [{ path: 'src', reason: '  ' }] } },
      /reason must explain/,
    ],
    [
      'an exception without a path',
      { product: 'w', kind: 'react', tarball: { allow: [{ reason: 'why' }] } },
      /path must be a non-empty glob/,
    ],
    [
      'an exception outside the package',
      { product: 'w', kind: 'react', tarball: { allow: [{ path: '../x', reason: 'why' }] } },
      /stay inside the package/,
    ],
    [
      'an absolute exception',
      { product: 'w', kind: 'react', tarball: { allow: [{ path: '/etc', reason: 'why' }] } },
      /stay inside the package/,
    ],
    [
      'an exception that is not an object',
      { product: 'w', kind: 'react', tarball: { allow: ['src'] } },
      /object with "path" and "reason"/,
    ],
    [
      'an exception with a typo',
      {
        product: 'w',
        kind: 'react',
        tarball: { allow: [{ path: 'src', reason: 'why', why: 'x' }] },
      },
      /unknown keys: why/,
    ],
  ];
  for (const [label, value, message] of invalid) {
    it(`rejects ${label}`, () => {
      rejects(value, message);
    });
  }
});

describe('peerProblems', () => {
  it('accepts the peers each kind needs', () => {
    assert.deepEqual(peerProblems('headless', undefined), []);
    assert.deepEqual(peerProblems('react', peerRangesFor('react')), []);
    assert.deepEqual(peerProblems('react-native', peerRangesFor('react-native')), []);
  });

  it('rejects a framework peer on a headless package', () => {
    assert.equal(peerProblems('headless', { react: '>=19', 'react-native': '>=0.86' }).length, 2);
  });

  it('rejects a react package without react, or with react-native', () => {
    assert.equal(peerProblems('react', {}).length, 1);
    assert.equal(peerProblems('react', { react: '>=19', 'react-native': '>=0.86' }).length, 1);
  });

  it('rejects a react-native package that lacks a peer', () => {
    assert.equal(peerProblems('react-native', { react: '>=19.2.3' }).length, 1);
    assert.equal(peerProblems('react-native', undefined).length, 2);
  });
});
