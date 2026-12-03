import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fixtureBunfig,
  fixtureDependencies,
  newestOfMinor,
  newestPatchOf,
  peerMinimum,
  planVendoring,
  rangeFloor,
} from './compat.ts';
import { isScriptError } from './errors.ts';
import { publicPackage } from './fixtures.ts';
import type { RegistryPackage } from './registry.ts';
import type { PackageManifest, WorkspacePackage } from './workspace.ts';

const text = (range: string): string | undefined => {
  const floor = rangeFloor(range);
  return floor === undefined ? undefined : `${floor.major}.${floor.minor}.${floor.patch}`;
};

describe('rangeFloor', () => {
  const readable: readonly (readonly [string, string])[] = [
    ['>=19.2', '19.2.0'],
    ['>=19.2.3', '19.2.3'],
    ['>= 19.2', '19.2.0'],
    ['^19.2.0', '19.2.0'],
    ['^19.2', '19.2.0'],
    ['^19', '19.0.0'],
    ['>=19', '19.0.0'],
    ['~19.2', '19.2.0'],
    ['~19.2.4', '19.2.4'],
    ['19.2.1', '19.2.1'],
    ['=19.2.1', '19.2.1'],
    ['19.2.x', '19.2.0'],
    ['^0.86.1', '0.86.1'],
    ['>=19.2 <21', '19.2.0'],
    ['>=19.2 <=20.9', '19.2.0'],
    ['<21 >=19.2', '19.2.0'],
    ['>=19.2 >=19.3', '19.3.0'],
    ['^19.2 || ^20.0', '19.2.0'],
    ['^20.0 || ^19.2', '19.2.0'],
    ['^19.2.0 || ^20.0.0 || >=21.1', '19.2.0'],
    [' ^19.2 ', '19.2.0'],
  ];
  for (const [range, floor] of readable) {
    it(`reads ${JSON.stringify(range)} as ${floor}`, () => {
      assert.equal(text(range), floor);
    });
  }

  const unreadable: readonly string[] = [
    '',
    '*',
    'x',
    'latest',
    '<21',
    '<=20.9',
    '>19.2.0',
    '^20.0.0-rc.0',
    '19.2.0 - 20',
    '^19.2 || *',
    '^19.2 || <21',
    '^19.2 ||',
  ];
  for (const range of unreadable) {
    it(`cannot give a floor for ${JSON.stringify(range)}`, () => {
      assert.equal(rangeFloor(range), undefined);
    });
  }
});

describe('peerMinimum', () => {
  const pkg = (peerDependencies: Record<string, string> | undefined) => ({
    name: '@acme/widgets-react',
    relativeDir: 'packages/widgets-react',
    manifest: (peerDependencies === undefined
      ? {}
      : { peerDependencies }) satisfies PackageManifest,
  });

  it('reads the floor of the named peer', () => {
    const floor = peerMinimum(pkg({ react: '^19.0 || ^20', other: '>=1.0' }), 'react');
    assert.deepEqual([floor.major, floor.minor, floor.patch], [19, 0, 0]);
  });

  for (const [label, peers] of [
    ['a range without a lower bound', { react: '*' }],
    ['a missing peer', {}],
    ['no peers at all', undefined],
  ] as const) {
    it(`fails for ${label}, naming the package, the field and the file to edit`, () => {
      assert.throws(
        () => peerMinimum(pkg(peers), 'react'),
        (error: unknown) =>
          isScriptError(error) &&
          error._tag === 'WorkspaceInvalid' &&
          error.message.includes('package=@acme/widgets-react') &&
          error.message.includes('field=peerDependencies["react"]') &&
          error.message.includes('packages/widgets-react/package.json') &&
          error.message.includes('">=X.Y[.Z]", "^X.Y[.Z]" or "~X.Y[.Z]"'),
      );
    });
  }
});

const workspacePackage = (
  name: string,
  manifest: Partial<PackageManifest> = {},
  isPrivate = false,
): WorkspacePackage => ({
  ...publicPackage({ name, kind: 'headless', manifest: { name, version: '1.0.0', ...manifest } }),
  isPrivate,
});

const workspaceOf = (
  ...packages: readonly WorkspacePackage[]
): ReadonlyMap<string, WorkspacePackage> => new Map(packages.map((pkg) => [pkg.name, pkg]));

const vendored = (manifest: PackageManifest, workspace: ReadonlyMap<string, WorkspacePackage>) =>
  planVendoring(manifest, workspace).map((pkg) => pkg.name);

describe('planVendoring', () => {
  const core = workspacePackage('@acme/core');
  const utils = workspacePackage('@acme/test-utils', {}, true);
  const workspace = workspaceOf(
    core,
    utils,
    workspacePackage('@acme/adapter', { dependencies: { '@acme/core': 'workspace:^' } }),
  );

  const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
  for (const field of fields) {
    it(`vendors a workspace package referenced in ${field}`, () => {
      const manifest = { name: '@acme/widgets', [field]: { '@acme/test-utils': 'workspace:^' } };
      assert.deepEqual(vendored(manifest, workspace), ['@acme/test-utils']);
    });
  }

  it('leaves packages from npm alone', () => {
    const manifest = {
      name: '@acme/widgets',
      dependencies: { react: '^19.0.0' },
      peerDependencies: { 'react-native': '>=0.86' },
    };
    assert.deepEqual(vendored(manifest, workspace), []);
  });

  it('vendors what a vendored package installs, dependencies first', () => {
    const manifest = {
      name: '@acme/widgets',
      devDependencies: { '@acme/adapter': 'workspace:^' },
    };
    assert.deepEqual(vendored(manifest, workspace), ['@acme/core', '@acme/adapter']);
  });

  it('follows the peers and optional dependencies of a vendored package, not its devDependencies', () => {
    const peerOwner = workspacePackage('@acme/peer-owner', {
      peerDependencies: { '@acme/core': 'workspace:^' },
      optionalDependencies: { '@acme/test-utils': 'workspace:^' },
      devDependencies: { '@acme/tooling': 'workspace:^' },
    });
    const everything = workspaceOf(core, utils, peerOwner, workspacePackage('@acme/tooling'));
    const manifest = { name: '@acme/widgets', dependencies: { '@acme/peer-owner': 'workspace:^' } };
    assert.deepEqual(vendored(manifest, everything).sort(), [
      '@acme/core',
      '@acme/peer-owner',
      '@acme/test-utils',
    ]);
  });

  it('ignores a reference to the package under test, directly or through a vendored package', () => {
    const adapter = workspacePackage('@acme/adapter', {
      dependencies: { '@acme/widgets': 'workspace:^' },
    });
    const self = workspacePackage('@acme/widgets');
    const manifest = {
      name: '@acme/widgets',
      dependencies: { '@acme/widgets': 'workspace:^' },
      devDependencies: { '@acme/adapter': 'workspace:^' },
    };
    assert.deepEqual(vendored(manifest, workspaceOf(self, adapter)), ['@acme/adapter']);
  });

  it('fails early when a workspace: reference names no workspace package', () => {
    const manifest = {
      name: '@acme/widgets',
      devDependencies: { '@acme/missing': 'workspace:^' },
    };
    assert.throws(
      () => planVendoring(manifest, workspace),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        error.message.includes('package=@acme/widgets') &&
        error.message.includes('field=devDependencies') &&
        error.message.includes('dependency=@acme/missing'),
    );
  });

  it('names the vendored package that holds the bad reference', () => {
    const broken = workspacePackage('@acme/broken', {
      peerDependencies: { '@acme/missing': 'workspace:*' },
    });
    assert.throws(
      () =>
        planVendoring(
          { name: '@acme/widgets', dependencies: { '@acme/broken': 'workspace:^' } },
          workspaceOf(broken),
        ),
      (error: unknown) =>
        isScriptError(error) &&
        error.message.includes('package=@acme/broken') &&
        error.message.includes('field=peerDependencies') &&
        error.message.includes('dependency=@acme/missing'),
    );
  });
});

describe('fixtureDependencies', () => {
  const tarballs = new Map([
    ['@acme/core', 'file:./vendor/core.tgz'],
    ['@acme/test-utils', 'file:./vendor/test-utils.tgz'],
  ]);

  it('points a vendored package at its tarball in every field it appears in', () => {
    const result = fixtureDependencies(
      {
        dependencies: { '@acme/core': 'workspace:^', zod: '^4.0.0' },
        devDependencies: { '@acme/test-utils': 'workspace:^', 'bun-types': '^1.4.0' },
        optionalDependencies: { '@acme/core': 'workspace:^' },
      },
      tarballs,
      {},
    );
    assert.deepEqual(result.dependencies, {
      '@acme/core': 'file:./vendor/core.tgz',
      zod: '^4.0.0',
    });
    assert.deepEqual(result.devDependencies, {
      '@acme/test-utils': 'file:./vendor/test-utils.tgz',
      'bun-types': '^1.4.0',
    });
    assert.deepEqual(result.optionalDependencies, { '@acme/core': 'file:./vendor/core.tgz' });
  });

  it('installs a workspace peer from its tarball and keeps the other peers', () => {
    const result = fixtureDependencies(
      {
        dependencies: { zod: '^4.0.0' },
        peerDependencies: { '@acme/core': 'workspace:^', react: '>=19' },
      },
      tarballs,
      {},
    );
    assert.deepEqual(result.peerDependencies, { react: '>=19' });
    assert.deepEqual(result.dependencies, {
      zod: '^4.0.0',
      '@acme/core': 'file:./vendor/core.tgz',
    });
  });

  it('does not install a peer twice when a development dependency installs it already', () => {
    const result = fixtureDependencies(
      {
        peerDependencies: { '@acme/core': 'workspace:^' },
        devDependencies: { '@acme/core': 'workspace:^' },
      },
      tarballs,
      {},
    );
    assert.deepEqual(result.dependencies, {});
    assert.deepEqual(result.devDependencies, { '@acme/core': 'file:./vendor/core.tgz' });
    assert.deepEqual(result.peerDependencies, {});
  });

  it('adds no field the package does not have', () => {
    const result = fixtureDependencies({ dependencies: {} }, tarballs, {});
    assert.equal(result.devDependencies, undefined);
    assert.equal(result.optionalDependencies, undefined);
    assert.equal(result.peerDependencies, undefined);
  });

  it('writes the range of a catalog reference, because the fixture has no catalog', () => {
    const result = fixtureDependencies(
      {
        dependencies: { zod: 'catalog:' },
        devDependencies: {
          '@acme/core': 'workspace:^',
          'bun-types': 'catalog:',
          jest: 'catalog:old',
        },
        peerDependencies: { react: 'catalog:' },
      },
      tarballs,
      {
        catalog: { zod: '^4.0.0', 'bun-types': '^1.4.0', react: '>=19' },
        catalogs: { old: { jest: '^29.0.0' } },
      },
    );
    assert.deepEqual(result.dependencies, { zod: '^4.0.0' });
    assert.deepEqual(result.devDependencies, {
      '@acme/core': 'file:./vendor/core.tgz',
      'bun-types': '^1.4.0',
      jest: '^29.0.0',
    });
    assert.deepEqual(result.peerDependencies, { react: '>=19' });
  });

  it('fails on a catalog reference the root does not define', () => {
    assert.throws(
      () => fixtureDependencies({ devDependencies: { zod: 'catalog:' } }, tarballs, {}),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        error.message.includes('name=zod'),
    );
  });
});

describe('floor version of a React peer', () => {
  const published = (...versions: string[]): RegistryPackage => ({
    exists: true,
    versions: new Map(versions.map((version) => [version, { peerDependencies: {} }])),
    distTags: {},
  });
  const react = published(
    '18.3.1',
    '19.0.0',
    '19.0.4',
    '19.1.0',
    '19.2.0',
    '19.2.3',
    '19.3.0-rc.0',
    '19.3.0',
  );
  const floorJob = (range: string): string =>
    newestPatchOf(
      'react',
      react,
      peerMinimum(
        {
          name: '@acme/widgets-react',
          relativeDir: 'packages/widgets-react',
          manifest: { peerDependencies: { react: range } },
        },
        'react',
      ),
    );

  it('tests the newest patch of the minor the peer range starts at, never an older major', () => {
    assert.equal(floorJob('>=19'), '19.0.4');
    assert.equal(floorJob('^19.0.0'), '19.0.4');
    assert.equal(floorJob('>=19.2.3'), '19.2.3');
    assert.equal(floorJob('^19.2 || ^20'), '19.2.3');
  });

  it('follows the manifest: a lower peer range gives the lower floor', () => {
    assert.equal(floorJob('>=18.3'), '18.3.1');
  });

  it('skips pre-releases and picks the type packages of the same minor', () => {
    const types = published('19.0.1', '19.0.14', '19.1.2', '19.2.0-rc.1');
    assert.equal(newestOfMinor('@types/react', types, '19.0.4'), '19.0.14');
    assert.throws(
      () => newestOfMinor('@types/react', types, '19.2.0'),
      (error: unknown) => isScriptError(error) && error._tag === 'RegistryUnavailable',
    );
  });
});

describe('fixtureBunfig', () => {
  const packageDir = '/work/packages/widgets-react';

  it('keeps the package test configuration and adds the hoisted linker', () => {
    const own = '[test]\npreload = ["./test/happy-dom.ts"]\ncoverageThreshold = { lines = 1.0 }\n';
    assert.equal(
      fixtureBunfig(own, packageDir),
      `${own.trimEnd()}\n\n[install]\nlinker = "hoisted"\n`,
    );
  });

  it('is only the install table for a package without a bunfig.toml', () => {
    assert.equal(fixtureBunfig('', packageDir), '[install]\nlinker = "hoisted"\n');
    assert.equal(fixtureBunfig('\n\n', packageDir), '[install]\nlinker = "hoisted"\n');
  });

  for (const own of ['[install]\nlinker = "isolated"\n', '[test]\n\n  [ install ]\nx = 1\n']) {
    it(`fails instead of overriding an [install] table of the package: ${JSON.stringify(own)}`, () => {
      assert.throws(
        () => fixtureBunfig(own, packageDir),
        (error: unknown) =>
          isScriptError(error) &&
          error._tag === 'WorkspaceInvalid' &&
          error.message.includes(`packageDir=${packageDir}`) &&
          error.message.includes('[install]'),
      );
    });
  }

  it('does not mistake keys or other tables that mention install for the install table', () => {
    const own = '[test]\ninstall = true\n[installer]\nx = 1\n';
    assert.equal(fixtureBunfig(own, packageDir).endsWith('[install]\nlinker = "hoisted"\n'), true);
  });
});
