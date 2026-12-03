import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compatPackage } from './compat.ts';
import { isScriptError } from './errors.ts';
import { publicPackage } from './fixtures.ts';
import { peerRangesFor } from './floors.ts';
import { compatibilityMatrix, type MatrixEntry } from './matrix.ts';
import type { PackageKind } from './r5n.ts';
import type { PublicPackage } from './workspace.ts';

const peers: Readonly<Record<PackageKind, Readonly<Record<string, string>>>> = {
  headless: peerRangesFor('headless'),
  react: peerRangesFor('react'),
  'react-native': peerRangesFor('react-native'),
};

const pkg = (name: string, kind: PackageKind, peerDependencies = peers[kind]): PublicPackage =>
  publicPackage({ name, kind, manifest: { name, version: '1.2.3', peerDependencies } });

const summary = (entries: readonly MatrixEntry[]): readonly string[] =>
  entries.map((entry) => `${entry.name} | ${entry.package} | ${entry.dir} | ${entry.script}`);

describe('compatibilityMatrix', () => {
  it('gives a react and a react-native package a floor and a latest job each', () => {
    const matrix = compatibilityMatrix([
      pkg('@acme/widgets-core', 'headless'),
      pkg('@acme/widgets-react', 'react'),
      pkg('widgets-native', 'react-native'),
    ]);
    assert.deepEqual(summary(matrix.floor.include), [
      'React floor | @acme/widgets-react | packages/widgets-react | tools/compat-react.ts',
      'React Native floor | widgets-native | packages/widgets-native | tools/compat-rn.ts',
    ]);
    assert.deepEqual(summary(matrix.latest.include), [
      'React latest | @acme/widgets-react | packages/widgets-react | tools/compat-react.ts',
      'React Native latest | widgets-native | packages/widgets-native | tools/compat-rn.ts',
    ]);
    assert.ok(matrix.floor.include.every((entry) => entry.target === 'floor'));
    assert.ok(matrix.latest.include.every((entry) => entry.target === 'latest'));
  });

  it('skips headless packages: there is no peer range to test', () => {
    const matrix = compatibilityMatrix([pkg('@acme/widgets-core', 'headless')]);
    assert.deepEqual(matrix, { floor: { include: [] }, latest: { include: [] } });
  });

  it('adds a package of a known kind without any other change, and names it in the job', () => {
    const matrix = compatibilityMatrix([
      pkg('@acme/widgets-react', 'react'),
      pkg('@acme/gadgets-react', 'react'),
      pkg('widgets-native', 'react-native'),
    ]);
    assert.deepEqual(
      matrix.floor.include.map((entry) => entry.name),
      [
        'React floor: @acme/widgets-react',
        'React floor: @acme/gadgets-react',
        'React Native floor',
      ],
    );
    const names = [...matrix.floor.include, ...matrix.latest.include].map((entry) => entry.name);
    assert.equal(new Set(names).size, names.length, 'job names are unique');
  });

  it('fails early when a peer range cannot give a floor, naming the package and the field', () => {
    assert.throws(
      () =>
        compatibilityMatrix([
          pkg('@acme/gadgets-react', 'react'),
          pkg('@acme/widgets-react', 'react', { react: '*' }),
        ]),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        error.message.includes('package=@acme/widgets-react') &&
        error.message.includes('field=peerDependencies["react"]') &&
        error.message.includes('packages/widgets-react/package.json') &&
        !error.message.includes('@acme/gadgets-react'),
    );
  });

  it('needs a floor for the react peer of a react-native package as well', () => {
    assert.throws(
      () =>
        compatibilityMatrix([
          pkg('widgets-native', 'react-native', { react: '*', 'react-native': '>=0.86' }),
        ]),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        error.message.includes('package=widgets-native') &&
        error.message.includes('field=peerDependencies["react"]'),
    );
  });

  it('accepts the usual npm range styles, which one new package must not turn red for everyone', () => {
    for (const range of ['^19.0.0', '^19.0 || ^20', '~19.0', '>=19.0 <21', '>=19.0.1']) {
      const matrix = compatibilityMatrix([pkg('@acme/widgets-react', 'react', { react: range })]);
      assert.equal(matrix.floor.include.length, 1, range);
    }
  });

  it('writes the folder with forward slashes, whatever the platform', () => {
    const windows = publicPackage({
      name: '@acme/widgets-react',
      kind: 'react',
      dir: 'packages\\widgets-react',
      manifest: { name: '@acme/widgets-react', version: '1.2.3', peerDependencies: peers.react },
    });
    assert.equal(compatibilityMatrix([windows]).floor.include[0]?.dir, 'packages/widgets-react');
  });

  it('fails early when the peers do not match the kind', () => {
    assert.throws(
      () => compatibilityMatrix([pkg('@acme/widgets-react', 'react', {})]),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        error.message.includes('@acme/widgets-react'),
    );
  });
});

describe('compatPackage', () => {
  const packages = [
    pkg('@acme/widgets-react', 'react'),
    pkg('widgets-native', 'react-native'),
    pkg('@acme/gadgets-native', 'react-native'),
  ];
  const usage = 'Usage: ...';

  it('picks the only package of the kind', () => {
    assert.equal(compatPackage(packages, 'react', undefined, usage).name, '@acme/widgets-react');
  });

  it('asks for --package-dir when several packages share the kind', () => {
    assert.throws(
      () => compatPackage(packages, 'react-native', undefined, usage),
      (error: unknown) => isScriptError(error) && error.message.includes('--package-dir'),
    );
  });

  it('reports a kind without packages', () => {
    assert.throws(
      () => compatPackage(packages, 'headless', undefined, usage),
      (error: unknown) =>
        isScriptError(error) && error.message.includes('no public workspace package'),
    );
  });

  it('selects by directory', () => {
    assert.equal(
      compatPackage(packages, 'react-native', '/work/packages/gadgets-native', usage).name,
      '@acme/gadgets-native',
    );
  });

  it('rejects a directory of another kind or outside the workspace', () => {
    assert.throws(
      () => compatPackage(packages, 'react', '/work/packages/widgets-native', usage),
      (error: unknown) => isScriptError(error) && error.message.includes('has kind "react-native"'),
    );
    assert.throws(
      () => compatPackage(packages, 'react', '/elsewhere', usage),
      (error: unknown) => isScriptError(error) && error.message.includes('not the directory'),
    );
  });
});
