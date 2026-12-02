import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { expectedFiles, exportTargets, type PlanInput, planBuild } from './build-plan.ts';
import { isScriptError } from './errors.ts';
import type { PackageKind } from './r5n.ts';

const present = (...files: readonly string[]): ((path: string) => boolean) => {
  const known = new Set(files);
  return (path) => known.has(path);
};

const headless = (overrides: Record<string, unknown> = {}): PlanInput => ({
  name: '@acme/core',
  kind: 'headless',
  manifest: {
    type: 'module',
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
    ...overrides,
  },
  exists: present('src/index.ts', 'src/dom.ts'),
});

const reactNative = (overrides: Partial<PlanInput> = {}): PlanInput => ({
  name: 'acme-native',
  kind: 'react-native',
  manifest: {
    type: 'module',
    exports: {
      '.': {
        'acme-source': './src/index.ts',
        import: {
          types: './lib/typescript/module/src/index.d.ts',
          default: './lib/module/index.js',
        },
        require: {
          types: './lib/typescript/commonjs/src/index.d.ts',
          default: './lib/commonjs/index.js',
        },
      },
      './package.json': './package.json',
    },
  },
  exists: present('src/index.tsx'),
  ...overrides,
});

const rejects = (action: () => unknown, ...fragments: readonly string[]): void => {
  assert.throws(
    action,
    (error: unknown) =>
      isScriptError(error) &&
      error._tag === 'WorkspaceInvalid' &&
      error.operation === 'plan the build' &&
      fragments.every((fragment) => error.message.includes(fragment)),
  );
};

describe('exportTargets', () => {
  it('lists every path with its subpath and conditions, in manifest order', () => {
    const targets = exportTargets({
      exports: { '.': { import: { types: './a.d.ts', default: './a.js' } }, './b': './b.js' },
    });
    assert.deepEqual(targets, [
      { subpath: '.', conditions: ['import', 'types'], path: './a.d.ts' },
      { subpath: '.', conditions: ['import', 'default'], path: './a.js' },
      { subpath: './b', conditions: [], path: './b.js' },
    ]);
  });

  it('reads a string, a conditions object and fallback arrays', () => {
    assert.deepEqual(exportTargets({ exports: './index.js' }), [
      { subpath: '.', conditions: [], path: './index.js' },
    ]);
    assert.deepEqual(exportTargets({ exports: { import: './i.js', require: './r.cjs' } }), [
      { subpath: '.', conditions: ['import'], path: './i.js' },
      { subpath: '.', conditions: ['require'], path: './r.cjs' },
    ]);
    assert.deepEqual(exportTargets({ exports: { '.': ['./a.js', './b.js'] } }).length, 2);
    assert.deepEqual(exportTargets({ exports: { '.': null } }), []);
    assert.deepEqual(exportTargets({}), []);
  });
});

describe('planBuild: bundle (headless and react)', () => {
  it('derives one entry per export and format, from src/<name>', () => {
    const plan = planBuild(headless());
    assert.equal(plan.strategy, 'bundle');
    assert.deepEqual(
      plan.formats.map((format) => [format.format, format.extension, format.outDir]),
      [
        ['esm', '.js', 'dist'],
        ['cjs', '.cjs', 'dist'],
      ],
    );
    assert.deepEqual(plan.formats[0]?.entries, [
      { name: 'index', source: 'src/index.ts', output: 'dist/index.js' },
      { name: 'dom', source: 'src/dom.ts', output: 'dist/dom.js' },
    ]);
    assert.deepEqual(
      plan.formats[1]?.entries.map((entry) => entry.output),
      ['dist/index.cjs', 'dist/dom.cjs'],
    );
    assert.deepEqual(plan.cleanDirs, ['dist']);
    assert.equal(plan.sourceMaps, false);
  });

  it('writes both declaration flavours the exports name, and keeps the .d.ts files', () => {
    const { declarations } = planBuild(headless());
    assert.deepEqual(declarations.compile, { dir: 'dist', stubType: undefined });
    assert.equal(declarations.keepTs, true);
    assert.deepEqual(declarations.flavours, ['.d.cts']);
    assert.deepEqual(declarations.expected, [
      'dist/dom.d.cts',
      'dist/dom.d.ts',
      'dist/index.d.cts',
      'dist/index.d.ts',
    ]);
  });

  it('lists every promised file, sorted', () => {
    assert.deepEqual(expectedFiles(planBuild(headless())), [
      'dist/dom.cjs',
      'dist/dom.d.cts',
      'dist/dom.d.ts',
      'dist/dom.js',
      'dist/index.cjs',
      'dist/index.d.cts',
      'dist/index.d.ts',
      'dist/index.js',
    ]);
  });

  it('plans an ESM-only package without a CommonJS flavour', () => {
    const plan = planBuild(
      headless({ exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } }),
    );
    assert.deepEqual(
      plan.formats.map((format) => format.format),
      ['esm'],
    );
    assert.deepEqual(plan.declarations.flavours, []);
  });

  it('takes the format of a plain .js file from the package type', () => {
    const exportsField = { '.': { types: './dist/index.d.ts', default: './dist/index.js' } };
    assert.deepEqual(
      planBuild(headless({ type: 'commonjs', exports: exportsField })).formats.map((f) => f.format),
      ['cjs'],
    );
    assert.deepEqual(
      planBuild(headless({ type: undefined, exports: exportsField })).formats.map((f) => f.format),
      ['cjs'],
    );
  });

  it('accepts .mjs outputs and nested entry names', () => {
    const plan = planBuild({
      ...headless({
        exports: {
          '.': { types: './dist/index.d.mts', default: './dist/index.mjs' },
          './deep': { types: './dist/deep/inner.d.mts', default: './dist/deep/inner.mjs' },
        },
      }),
      exists: present('src/index.ts', 'src/deep/inner.tsx'),
    });
    assert.deepEqual(plan.formats[0]?.entries, [
      { name: 'index', source: 'src/index.ts', output: 'dist/index.mjs' },
      { name: 'deep/inner', source: 'src/deep/inner.tsx', output: 'dist/deep/inner.mjs' },
    ]);
    assert.equal(plan.declarations.keepTs, false);
    assert.deepEqual(plan.declarations.flavours, ['.d.mts']);
  });

  it('ignores a source condition and non-script targets', () => {
    const plan = planBuild(
      headless({
        exports: {
          '.': {
            source: './src/index.ts',
            import: { types: './dist/index.d.ts', default: './dist/index.js' },
          },
          './package.json': './package.json',
        },
      }),
    );
    assert.deepEqual(expectedFiles(plan), ['dist/index.d.ts', 'dist/index.js']);
  });

  it('rejects a manifest that does not say what to build', () => {
    rejects(() => planBuild(headless({ exports: undefined })), '@acme/core', 'no JavaScript file');
    rejects(
      () => planBuild(headless({ exports: { '.': { default: './dist/index.js' } } })),
      'no declaration file',
    );
  });

  it('names the sources it looked for when one is missing', () => {
    rejects(
      () => planBuild({ ...headless(), exists: present('src/index.ts') }),
      './dist/dom.js',
      'src/dom.ts',
      'src/dom.tsx',
    );
  });

  it('rejects outputs in several folders, mixed extensions and paths that leave the package', () => {
    rejects(
      () =>
        planBuild(
          headless({
            exports: {
              '.': { types: './dist/index.d.ts', default: './dist/index.js' },
              './dom': { types: './dist/dom.d.ts', default: './build/dom.js' },
            },
          }),
        ),
      'one output folder',
    );
    rejects(
      () =>
        planBuild(
          headless({
            exports: {
              '.': { import: { types: './dist/index.d.ts', default: './dist/index.js' } },
              './dom': { import: { types: './dist/dom.d.ts', default: './dist/dom.mjs' } },
            },
          }),
        ),
      'share one extension',
    );
    rejects(
      () =>
        planBuild(headless({ exports: { '.': { types: './dist/a.d.ts', default: '../x/a.js' } } })),
      'must stay inside the package',
    );
  });

  it('rejects declarations outside the output folder', () => {
    rejects(
      () =>
        planBuild(
          headless({
            exports: { '.': { types: './types/index.d.ts', default: './dist/index.js' } },
          }),
        ),
      'must live in ./dist',
    );
  });

  it('refuses to clean the source folder or the package root', () => {
    rejects(
      () =>
        planBuild({
          ...headless({
            exports: { '.': { types: './src/index.d.ts', default: './src/index.js' } },
          }),
          exists: present('src/index.ts'),
        }),
      'no JavaScript file',
    );
    rejects(
      () =>
        planBuild({
          ...headless({ exports: { '.': { types: './index.d.ts', default: './index.js' } } }),
          exists: present('src/index.ts'),
        }),
      'not at the package root',
    );
    const base = reactNative();
    rejects(
      () =>
        planBuild({
          ...base,
          manifest: {
            ...base.manifest,
            exports: {
              '.': { import: { types: './t/module/src/index.d.ts', default: './index.js' } },
            },
          },
        }),
      'refusing to clean',
    );
  });
});

describe('planBuild: modules (react-native)', () => {
  it('builds one folder per module format and declares a CommonJS stub', () => {
    const plan = planBuild(reactNative());
    assert.equal(plan.strategy, 'modules');
    assert.deepEqual(
      plan.formats.map((format) => [format.format, format.outDir, format.stubType]),
      [
        ['esm', 'lib/module', undefined],
        ['cjs', 'lib/commonjs', 'commonjs'],
      ],
    );
    assert.deepEqual(plan.formats[0]?.entries, [
      { name: 'index', source: 'src/index.tsx', output: 'lib/module/index.js' },
    ]);
    assert.equal(plan.sourceMaps, true);
    assert.deepEqual(plan.cleanDirs, ['lib']);
  });

  it('compiles declarations once and copies them to the other module folder', () => {
    const { declarations } = planBuild(reactNative());
    assert.deepEqual(declarations.compile, { dir: 'lib/typescript/module', stubType: undefined });
    assert.deepEqual(declarations.copies, [
      { dir: 'lib/typescript/commonjs', stubType: 'commonjs' },
    ]);
    assert.deepEqual(declarations.expected, [
      'lib/typescript/commonjs/src/index.d.ts',
      'lib/typescript/module/src/index.d.ts',
    ]);
  });

  it('needs no stub when the package is CommonJS', () => {
    const base = reactNative();
    const plan = planBuild({ ...base, manifest: { ...base.manifest, type: undefined } });
    assert.deepEqual(
      plan.formats.map((format) => format.stubType),
      [undefined, undefined],
    );
  });

  it('rejects a declaration path that is not under the source-relative path', () => {
    const base = reactNative();
    rejects(
      () =>
        planBuild({
          ...base,
          manifest: {
            ...base.manifest,
            exports: {
              '.': {
                import: { types: './types/index.d.ts', default: './lib/module/index.js' },
              },
            },
          },
        }),
      'must end with src/index.d.ts',
    );
  });

  it('rejects outputs of one format that sit in several folders', () => {
    const base = reactNative();
    rejects(
      () =>
        planBuild({
          ...base,
          manifest: {
            ...base.manifest,
            exports: {
              '.': {
                import: { types: './t/module/src/index.d.ts', default: './lib/module/index.js' },
              },
              './x': { import: { types: './t/module/src/x.d.ts', default: './other/x.js' } },
            },
          },
          exists: present('src/index.tsx', 'src/x.ts'),
        }),
      'share a folder',
    );
  });
});

describe('planBuild: every kind has a strategy', () => {
  it('maps each kind', () => {
    const kinds: readonly PackageKind[] = ['headless', 'react', 'react-native'];
    for (const kind of kinds) {
      const input = kind === 'react-native' ? reactNative() : headless();
      assert.ok(planBuild({ ...input, kind }).formats.length > 0, kind);
    }
  });
});
