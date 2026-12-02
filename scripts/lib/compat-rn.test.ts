import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixtureTsconfig, type RnRegistries, rnMatrix } from './compat-rn.ts';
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

  it('removes what the suite does not need from the fixture', () => {
    const { devDependencies } = rnMatrix(
      'floor',
      pkg({ 'react-native': '>=0.86', react: '>=19.2.3' }),
      registries,
    );
    assert.equal(devDependencies['react-native-builder-bob'], null);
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
