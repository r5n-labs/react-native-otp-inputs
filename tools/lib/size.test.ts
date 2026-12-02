import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { isScriptError } from './errors.ts';
import type { PackageKind } from './r5n.ts';
import {
  formatSizeTable,
  gzipSize,
  measureBudget,
  type SizeResult,
  sizeEntrySource,
  sizeExternals,
  sizeJson,
  withinLimit,
} from './size.ts';
import { parseSizeBudgets } from './size-budget.ts';
import type { WorkspacePackage } from './workspace.ts';

const manifestOf = (manifest: Record<string, unknown>): Pick<WorkspacePackage, 'manifest'> => ({
  manifest,
});

describe('sizeExternals', () => {
  it('leaves out dependencies and peers, with their subpaths, and sorts them', () => {
    const pkg = manifestOf({
      dependencies: { '@acme/core': '^1.0.0' },
      peerDependencies: { react: '>=19' },
      optionalDependencies: { 'left-pad': '^1.0.0' },
      devDependencies: { typescript: '^5' },
    });
    assert.deepEqual(sizeExternals(pkg, [], []), [
      '@acme/core',
      '@acme/core/*',
      'left-pad',
      'left-pad/*',
      'react',
      'react/*',
    ]);
  });

  it('counts an included package in, but keeps what that package depends on out', () => {
    const pkg = manifestOf({
      dependencies: { '@acme/core': '^1.0.0' },
      peerDependencies: { react: '>=19' },
    });
    const core = manifestOf({
      dependencies: { tiny: '^1.0.0' },
      peerDependencies: { react: '>=19' },
    });
    assert.deepEqual(sizeExternals(pkg, [core], ['@acme/core']), [
      'react',
      'react/*',
      'tiny',
      'tiny/*',
    ]);
  });
});

describe('sizeEntrySource', () => {
  it('re-exports everything of a whole file and only the named exports otherwise', () => {
    assert.equal(
      sizeEntrySource(
        [{ file: 'dist/index.js' }, { file: 'dist/dom.js', exports: ['a', 'b'] }],
        '/pkg',
      ),
      'export * from "/pkg/dist/index.js";\nexport { a, b } from "/pkg/dist/dom.js";\n',
    );
  });
});

describe('limits and reports', () => {
  const budget = { name: 'all', limit: 4400, limitText: '4.4 kB', entries: [], include: [] };

  it('passes at the limit and fails one byte over', () => {
    assert.equal(withinLimit(budget, 4400), true);
    assert.equal(withinLimit(budget, 4401), false);
  });

  const results: readonly SizeResult[] = [
    { packageName: '@acme/core', budget, size: 3984, passed: true },
    { packageName: '@acme/core', budget: { ...budget, name: 'tree' }, size: 5000, passed: false },
  ];

  it('prints one aligned row per budget and flags the ones over', () => {
    const lines = formatSizeTable(results).split('\n');
    assert.equal(lines.length, 3);
    assert.match(lines[0] ?? '', /^package\s+budget\s+size\s+limit\s+headroom/);
    assert.match(lines[1] ?? '', /@acme\/core\s+all\s+3\.98 kB\s+4\.4 kB\s+9%\s+ok$/);
    assert.match(lines[2] ?? '', /@acme\/core\s+tree\s+5\.00 kB\s+4\.4 kB\s+-14%\s+OVER$/);
  });

  it('prints machine-readable results', () => {
    assert.deepEqual(JSON.parse(sizeJson(results)), [
      { package: '@acme/core', name: 'all', size: 3984, limit: 4400, passed: true },
      { package: '@acme/core', name: 'tree', size: 5000, limit: 4400, passed: false },
    ]);
  });

  it('gzips at level 9', () => {
    const text = new TextEncoder().encode('abc'.repeat(1000));
    assert.ok(gzipSize(text) < 60);
  });
});

describe('measureBudget', () => {
  let root = '';

  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  const words = (count: number): string =>
    Array.from({ length: count }, (_, index) => `w${(index * 7919) % 100003}x`).join(' ');

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'r5n-size-test-'));
    write(
      'node_modules/@acme/core/package.json',
      JSON.stringify({
        name: '@acme/core',
        type: 'module',
        exports: './index.js',
        sideEffects: false,
      }),
    );
    write('node_modules/@acme/core/index.js', `export const core = () => '${words(300)}';\n`);
    write(
      'dist/index.js',
      [
        "import { core } from '@acme/core';",
        "import { createElement } from 'react';",
        `export const small = () => createElement('i', null, 'small');`,
        `export const large = () => '${words(300)}';`,
        'export const withCore = () => core();',
        `export const dev = () => (__DEV__ ? '${words(300)}' : 'production');`,
        '',
      ].join('\n'),
    );
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  const pkg = (kind: PackageKind): WorkspacePackage & { readonly kind: PackageKind } => ({
    name: '@acme/widgets',
    version: '1.0.0',
    isPrivate: false,
    dir: root,
    relativeDir: 'packages/widgets',
    manifest: {
      dependencies: { '@acme/core': '^1.0.0' },
      peerDependencies: { react: '>=19' },
    },
    r5n: undefined,
    kind,
  });

  const core: WorkspacePackage = {
    ...pkg('headless'),
    name: '@acme/core',
    dir: join(root, 'node_modules/@acme/core'),
    manifest: {},
  };

  const budgetOf = (entry: unknown, include: readonly string[] = []) => {
    const [budget] = parseSizeBudgets('@acme/widgets', [
      { name: 'b', entry, limit: '100 kB', include },
    ]);
    assert.ok(budget);
    return budget;
  };

  it('measures only the named exports, so tree shaking counts', async () => {
    const whole = await measureBudget({
      pkg: pkg('react'),
      budget: budgetOf('dist/index.js'),
      included: [],
    });
    const small = await measureBudget({
      pkg: pkg('react'),
      budget: budgetOf([{ file: 'dist/index.js', exports: ['small'] }]),
      included: [],
    });
    assert.ok(small < 200, `small export is ${small} bytes`);
    assert.ok(whole > small + 500, `whole file ${whole} against ${small}`);
  });

  it('counts an included workspace package in and leaves a peer out', async () => {
    const entry = [{ file: 'dist/index.js', exports: ['withCore'] }];
    const without = await measureBudget({
      pkg: pkg('react'),
      budget: budgetOf(entry),
      included: [],
    });
    const withCore = await measureBudget({
      pkg: pkg('react'),
      budget: budgetOf(entry, ['@acme/core']),
      included: [core],
    });
    assert.ok(without < 200, `without the core: ${without}`);
    assert.ok(withCore > without + 500, `with the core: ${withCore}`);
  });

  it('measures React Native entries as a release build (__DEV__ is false)', async () => {
    const entry = [{ file: 'dist/index.js', exports: ['dev'] }];
    const development = await measureBudget({
      pkg: pkg('react'),
      budget: budgetOf(entry),
      included: [],
    });
    const production = await measureBudget({
      pkg: pkg('react-native'),
      budget: budgetOf(entry),
      included: [],
    });
    assert.ok(development > production + 500, `${development} against ${production}`);
  });

  it('fails, naming the file, when the package is not built', async () => {
    await assert.rejects(
      measureBudget({ pkg: pkg('react'), budget: budgetOf('dist/missing.js'), included: [] }),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'BuildFailed' &&
        error.message.includes('dist/missing.js') &&
        error.message.includes('build the package first'),
    );
  });
});
