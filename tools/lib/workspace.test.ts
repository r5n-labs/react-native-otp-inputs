import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isScriptError } from './errors.ts';
import { publicPackage } from './fixtures.ts';
import {
  packagesOfKind,
  parseGithubRepository,
  publicPackagesOf,
  repositoryUrl,
  requirePublicMetadata,
  resolveCatalogRange,
  selectPackages,
  sortByDependencies,
  type WorkspacePackage,
} from './workspace.ts';

const names = (packages: readonly { readonly name: string }[]): readonly string[] =>
  packages.map((pkg) => pkg.name);

type DependencyField =
  | 'dependencies'
  | 'devDependencies'
  | 'peerDependencies'
  | 'optionalDependencies';

const withDependencies = (
  name: string,
  dependencies: readonly string[],
  field: DependencyField = 'dependencies',
): WorkspacePackage => {
  const base = publicPackage({ name, kind: 'headless' });
  return {
    ...base,
    manifest: {
      ...base.manifest,
      [field]: Object.fromEntries(dependencies.map((dependency) => [dependency, 'workspace:^'])),
    },
  };
};

const privatePackage = (name: string): WorkspacePackage => ({
  ...publicPackage({ name, kind: 'headless' }),
  isPrivate: true,
  r5n: undefined,
});

const rejectsWorkspace = (action: () => unknown, ...fragments: readonly string[]): void => {
  assert.throws(
    action,
    (error: unknown) =>
      isScriptError(error) &&
      error._tag === 'WorkspaceInvalid' &&
      fragments.every((fragment) => error.message.includes(fragment)),
  );
};

describe('sortByDependencies', () => {
  it('puts dependencies before their dependants and is stable by name otherwise', () => {
    const sorted = sortByDependencies([
      withDependencies('c', ['b']),
      withDependencies('b', ['a']),
      withDependencies('z', []),
      withDependencies('a', []),
    ]);
    assert.deepEqual(names(sorted), ['a', 'z', 'b', 'c']);
  });

  it('ignores dependencies outside the workspace', () => {
    assert.deepEqual(names(sortByDependencies([withDependencies('a', ['react'])])), ['a']);
  });

  it('rejects a cycle', () => {
    assert.throws(
      () => sortByDependencies([withDependencies('a', ['b']), withDependencies('b', ['a'])]),
      (error: unknown) => isScriptError(error) && error._tag === 'WorkspaceInvalid',
    );
  });

  for (const field of ['peerDependencies', 'optionalDependencies'] as const) {
    it(`rejects a cycle through ${field}`, () => {
      rejectsWorkspace(() =>
        sortByDependencies([withDependencies('a', ['b'], field), withDependencies('b', ['a'])]),
      );
    });
  }

  it('builds a development dependency first, so a package that bundles it finds it built', () => {
    const sorted = sortByDependencies([
      withDependencies('a', ['z'], 'devDependencies'),
      withDependencies('z', []),
    ]);
    assert.deepEqual(names(sorted), ['z', 'a']);
  });

  it('accepts a cycle that only development dependencies close, ordered by name', () => {
    const sorted = sortByDependencies([
      withDependencies('b', ['a'], 'devDependencies'),
      withDependencies('a', ['b'], 'devDependencies'),
      withDependencies('c', ['b']),
    ]);
    assert.deepEqual(names(sorted), ['a', 'b', 'c']);
  });

  it('lets the runtime dependency decide when a development dependency points back', () => {
    const sorted = sortByDependencies([
      withDependencies('a', ['b']),
      withDependencies('b', ['a'], 'devDependencies'),
    ]);
    assert.deepEqual(names(sorted), ['b', 'a']);
  });

  it('still rejects a runtime cycle next to development dependencies', () => {
    rejectsWorkspace(() =>
      sortByDependencies([
        withDependencies('a', ['b']),
        withDependencies('b', ['a']),
        withDependencies('c', ['a'], 'devDependencies'),
      ]),
    );
  });

  it('ignores a package that names itself', () => {
    assert.deepEqual(names(sortByDependencies([withDependencies('a', ['a'])])), ['a']);
  });
});

describe('requirePublicMetadata', () => {
  it('requires the r5n block on every public package, naming the packages without one', () => {
    const missing = { ...publicPackage({ name: 'widgets-a', kind: 'react' }), r5n: undefined };
    assert.throws(
      () =>
        requirePublicMetadata([publicPackage({ name: 'ok', kind: 'react' }), missing], new Set()),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'WorkspaceInvalid' &&
        error.message.includes('widgets-a'),
    );
  });
});

describe('a public package may not install a private workspace package', () => {
  const internal = new Set(['@acme/internal']);

  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
    it(`rejects ${field}, naming the package, the field and the dependency`, () => {
      rejectsWorkspace(
        () =>
          requirePublicMetadata([withDependencies('@acme/a', ['@acme/internal'], field)], internal),
        'package=@acme/a',
        `field=${field}`,
        'dependency=@acme/internal',
        'packages/a/package.json',
      );
    });
  }

  it('allows devDependencies: they are not installed with the package', () => {
    const pkg = withDependencies('@acme/a', ['@acme/internal'], 'devDependencies');
    assert.equal(requirePublicMetadata([pkg], internal).length, 1);
  });

  it('is reported when the public packages are read, before any script uses them', () => {
    rejectsWorkspace(
      () =>
        publicPackagesOf([
          withDependencies('@acme/a', ['@acme/internal']),
          privatePackage('@acme/internal'),
        ]),
      'dependency=@acme/internal',
    );
  });
});

describe('publicPackagesOf', () => {
  it('leaves private packages out, without asking them for an r5n block, in publish order', () => {
    const packages = publicPackagesOf([
      withDependencies('@acme/b', ['@acme/a']),
      privatePackage('@acme/tools'),
      withDependencies('@acme/a', []),
    ]);
    assert.deepEqual(names(packages), ['@acme/a', '@acme/b']);
  });
});

describe('selectPackages and packagesOfKind', () => {
  const packages = [
    publicPackage({ name: '@acme/a', kind: 'react' }),
    publicPackage({ name: '@acme/b', kind: 'headless' }),
  ];

  it('selects by name or by directory, and everything without selectors', () => {
    assert.deepEqual(names(selectPackages(packages, ['@acme/b'])), ['@acme/b']);
    assert.deepEqual(names(selectPackages(packages, ['/work/packages/a'])), ['@acme/a']);
    assert.deepEqual(names(selectPackages(packages, [])), ['@acme/a', '@acme/b']);
  });

  it('rejects an unknown selector, listing the known names', () => {
    assert.throws(
      () => selectPackages(packages, ['nope']),
      (error: unknown) =>
        isScriptError(error) && error._tag === 'UsageError' && error.message.includes('@acme/a'),
    );
  });

  it('filters by kind', () => {
    assert.deepEqual(names(packagesOfKind(packages, 'headless')), ['@acme/b']);
  });
});

describe('GitHub repository parsing', () => {
  it('reads owner/name from the usual URL forms', () => {
    for (const url of [
      'git+https://github.com/acme/widgets.git',
      'https://github.com/acme/widgets',
      'git@github.com:acme/widgets.git',
    ]) {
      assert.equal(parseGithubRepository(url), 'acme/widgets', url);
    }
  });

  it('rejects other hosts and missing values', () => {
    assert.equal(parseGithubRepository('https://example.com/acme/widgets.git'), undefined);
    assert.equal(parseGithubRepository(undefined), undefined);
  });

  it('reads the repository field in both of its forms', () => {
    assert.equal(repositoryUrl({ repository: 'https://github.com/a/b' }), 'https://github.com/a/b');
    assert.equal(
      repositoryUrl({ repository: { url: 'https://github.com/a/b' } }),
      'https://github.com/a/b',
    );
    assert.equal(repositoryUrl({}), undefined);
  });
});

describe('resolveCatalogRange', () => {
  const root = {
    catalog: { react: '19.3.1' },
    catalogs: { testing: { jest: '^30.0.0' } },
  };

  it('resolves the default catalog and a named one', () => {
    assert.equal(resolveCatalogRange(root, 'react', 'catalog:'), '19.3.1');
    assert.equal(resolveCatalogRange(root, 'jest', 'catalog:testing'), '^30.0.0');
  });

  it('returns any other range unchanged', () => {
    assert.equal(resolveCatalogRange(root, 'zod', '^4.0.0'), '^4.0.0');
    assert.equal(resolveCatalogRange(root, 'react', 'workspace:^'), 'workspace:^');
  });

  for (const [name, range, where] of [
    ['vue', 'catalog:', '"catalog"'],
    ['jest', 'catalog:', '"catalog"'],
    ['react', 'catalog:testing', '"catalogs.testing"'],
    ['react', 'catalog:missing', '"catalogs.missing"'],
  ] as const) {
    it(`names the missing entry for ${name} in ${range}`, () => {
      assert.throws(
        () => resolveCatalogRange(root, name, range),
        (error: unknown) =>
          isScriptError(error) &&
          error._tag === 'WorkspaceInvalid' &&
          error.message.includes(`name=${name}`) &&
          error.message.includes(where),
      );
    });
  }
});
