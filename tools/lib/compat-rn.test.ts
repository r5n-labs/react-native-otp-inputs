import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compilesConformance, fixtureTsconfig, type RnRegistries, rnMatrix } from './compat-rn.ts';
import { isScriptError } from './errors.ts';
import type { RegistryPackage } from './registry.ts';

const published = (
  versions: Readonly<Record<string, Readonly<Record<string, string>>>>,
  distTags: Readonly<Record<string, string>> = {},
): RegistryPackage => ({
  exists: true,
  versions: new Map(
    Object.entries(versions).map(([version, peerDependencies]) => [version, { peerDependencies }]),
  ),
  distTags,
});

const registries: RnRegistries = {
  reactNative: published(
    {
      '0.84.1': { react: '^19.2.0' },
      '0.86.0': { react: '^19.2.3' },
      '0.86.3': { react: '^19.2.3' },
      '0.87.0-rc.0': { react: '^19.3.0' },
      '0.88.1': { react: '^19.3.0' },
    },
    { latest: '0.88.1' },
  ),
  react: published({
    '19.2.0': {},
    '19.2.3': {},
    '19.2.7': {},
    '19.3.0-rc.1': {},
    '19.3.0': {},
  }),
  reactTypes: published({ '19.2.1': {}, '19.2.14': {}, '19.3.2': {}, '19.3.3': {} }),
};

const pkg = (peers: Record<string, string>) => ({
  name: 'acme-native',
  relativeDir: 'packages/acme-native',
  manifest: { peerDependencies: peers },
});

describe('rnMatrix', () => {
  it('floor: the newest patch of the minor each peer range starts at', () => {
    const matrix = rnMatrix(
      'floor',
      pkg({ 'react-native': '>=0.86', react: '>=19.2.3' }),
      registries,
    );
    assert.equal(matrix.reactNative, '0.86.3');
    assert.equal(matrix.react, '19.2.7');
    assert.equal(matrix.devDependencies['@types/react'], '19.2.14');
  });

  it('floor: follows the manifest, there is no version written in the script', () => {
    const matrix = rnMatrix('floor', pkg({ 'react-native': '^0.84', react: '>=19.2' }), registries);
    assert.equal(matrix.reactNative, '0.84.1');
    assert.equal(matrix.react, '19.2.7');
  });

  it('latest: the latest dist-tag with the React its peer range starts at', () => {
    const matrix = rnMatrix(
      'latest',
      pkg({ 'react-native': '>=0.86', react: '>=19.2.3' }),
      registries,
    );
    assert.equal(matrix.reactNative, '0.88.1');
    assert.equal(matrix.react, '19.3.0');
    assert.equal(matrix.devDependencies['@types/react'], '19.3.3');
  });

  it('floor: rejects a react range whose minor is older than the one the chosen react-native needs', () => {
    assert.throws(
      () => rnMatrix('floor', pkg({ 'react-native': '>=0.88', react: '>=19.2.3' }), registries),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        /react-native@0\.88\.1 needs react \^19\.3\.0/.test(error.message),
    );
  });

  it('fails when a peer range has no lower bound or latest is missing', () => {
    assert.throws(
      () => rnMatrix('floor', pkg({ 'react-native': '*', react: '>=19.2.3' }), registries),
      (error: unknown) => isScriptError(error) && error._tag === 'WorkspaceInvalid',
    );
    assert.throws(
      () =>
        rnMatrix('latest', pkg({ 'react-native': '>=0.86', react: '>=19.2.3' }), {
          ...registries,
          reactNative: published({ '0.86.0': { react: '^19.2.3' } }),
        }),
      (error: unknown) => isScriptError(error) && error._tag === 'RegistryUnavailable',
    );
  });
});

describe('fixtureTsconfig', () => {
  const base = JSON.stringify({
    compilerOptions: { strict: true, jsx: 'react-jsx', types: [] },
  });

  it('inlines the workspace base and keeps what the package checks', () => {
    const own = JSON.stringify({
      extends: '../../tsconfig.base.json',
      compilerOptions: { rootDir: '.', types: ['bun'], noEmit: true },
      include: ['src', 'test'],
    });
    assert.deepEqual(JSON.parse(fixtureTsconfig(base, own)), {
      compilerOptions: {
        strict: true,
        jsx: 'react-jsx',
        rootDir: '.',
        types: ['bun'],
        noEmit: true,
      },
      include: ['src', 'test'],
    });
  });

  it('names the file that is not valid JSON', () => {
    assert.throws(
      () => fixtureTsconfig(base, '{'),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        /tsconfig\.json/.test(error.message),
    );
  });
});

describe('compilesConformance', () => {
  const listing = (...files: readonly string[]): string => `${files.join('\n')}\n`;
  const shared = '/work/node_modules/@r5n/test-react-native/src/conformance.ts';

  it('accepts a program that compiles the conformance file of the shared double', () => {
    assert.equal(
      compilesConformance(listing('/work/src/index.ts', shared, '/work/test/conformance.ts')),
      true,
    );
    // From the workspace the folder is a symlink target: no `node_modules` in the path.
    assert.equal(
      compilesConformance(listing('/repo/packages/test-react-native/src/conformance.ts')),
      true,
    );
    assert.equal(
      compilesConformance(listing('C:\\repo\\packages\\test-react-native\\src\\conformance.ts')),
      true,
    );
  });

  it('rejects a program where the package re-export is missing or emptied', () => {
    // The package's own file is listed even when it is empty: it must not count.
    assert.equal(
      compilesConformance(listing('/work/src/index.ts', '/work/test/conformance.ts')),
      false,
    );
    assert.equal(compilesConformance(''), false);
  });

  it('rejects look-alikes: another package, another file, another folder', () => {
    for (const path of [
      '/work/node_modules/@r5n/test-react-native-extra/src/conformance.ts',
      '/work/node_modules/@r5n/test-react-native/src/conformance.d.ts',
      '/work/node_modules/@r5n/test-react-native/src/react-native.ts',
      '/work/node_modules/other/test-react-native/lib/conformance.ts',
      '/work/node_modules/@r5n/test-react-native/src/nested/conformance.ts.map',
      '/work/node_modules/@r5n/test-react-native/src/conformance.ts.map',
    ]) {
      assert.equal(compilesConformance(listing(path)), false, path);
    }
  });
});
