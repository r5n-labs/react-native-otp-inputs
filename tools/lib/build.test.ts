/**
 * Builds small real packages (Bun.build and tsc, no mocks) in a scratch folder under
 * `node_modules/.cache`, so `tsc` and React resolve from the workspace, and checks the output a
 * consumer gets.
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { type BuildablePackage, buildPackage, externalsOf, listSourceFiles } from './build.ts';
import { isScriptError } from './errors.ts';
import type { PackageKind } from './r5n.ts';
import { repoRoot } from './workspace.ts';

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    lib: ['ES2022', 'DOM'],
    module: 'ESNext',
    moduleResolution: 'Bundler',
    jsx: 'react-jsx',
    strict: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    isolatedDeclarations: true,
    skipLibCheck: true,
    noEmit: true,
  },
};

const tsconfigBuild = (rootDir: string): object => ({
  extends: './tsconfig.json',
  compilerOptions: {
    rootDir,
    noEmit: false,
    emitDeclarationOnly: true,
    declaration: true,
    declarationMap: false,
    types: [],
  },
  include: ['src'],
  exclude: ['src/**/*.test.ts', 'src/**/__tests__'],
});

let scratch = '';

const write = (directory: string, path: string, text: string): void => {
  mkdirSync(dirname(join(directory, path)), { recursive: true });
  writeFileSync(join(directory, path), text);
};

const read = (directory: string, path: string): string =>
  readFileSync(join(directory, path), 'utf8');

const files = (directory: string, folder: string): readonly string[] =>
  readdirSync(join(directory, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(directory, folder).length + 1))
    .sort();

const fixture = (
  name: string,
  kind: PackageKind,
  manifest: Record<string, unknown>,
  sources: Readonly<Record<string, string>>,
  options: { readonly buildConfig?: boolean } = {},
): BuildablePackage => {
  const dir = join(scratch, name);
  write(
    dir,
    'package.json',
    JSON.stringify({ name, version: '1.0.0', type: 'module', ...manifest }),
  );
  write(dir, 'tsconfig.json', JSON.stringify(TSCONFIG));
  if (options.buildConfig !== false) {
    write(
      dir,
      'tsconfig.build.json',
      JSON.stringify(tsconfigBuild(kind === 'react-native' ? '.' : 'src')),
    );
  }
  for (const [path, text] of Object.entries(sources)) {
    write(dir, path, text);
  }
  return {
    name,
    version: '1.0.0',
    isPrivate: false,
    dir,
    relativeDir: name,
    manifest: { name, version: '1.0.0', type: 'module', ...manifest },
    r5n: { product: 'fixture', kind, flagship: false, tarballAllow: [] },
  };
};

const rejectsBuild = async (
  pkg: BuildablePackage,
  tag: 'BuildFailed' | 'WorkspaceInvalid',
  ...fragments: readonly string[]
): Promise<void> => {
  await assert.rejects(
    buildPackage(pkg),
    (error: unknown) =>
      isScriptError(error) &&
      error._tag === tag &&
      fragments.every((fragment) => error.message.includes(fragment)),
  );
};

before(() => {
  const cache = join(repoRoot, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  scratch = mkdtempSync(join(cache, 'r5n-build-test-'));
});

after(() => rmSync(scratch, { recursive: true, force: true }));

const HEADLESS_EXPORTS = {
  '.': {
    import: { types: './dist/index.d.ts', default: './dist/index.js' },
    require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
  },
  './dom': {
    import: { types: './dist/dom.d.ts', default: './dist/dom.js' },
    require: { types: './dist/dom.d.cts', default: './dist/dom.cjs' },
  },
  './package.json': './package.json',
};

describe('buildPackage: headless (bundles)', () => {
  let pkg: BuildablePackage;

  before(async () => {
    pkg = fixture(
      'headless',
      'headless',
      { exports: HEADLESS_EXPORTS },
      {
        'src/chars.ts':
          'export const sanitize = (text: string): string => text.replace(/\\D/g, "");\n',
        'src/index.ts': [
          "export { sanitize } from './chars';",
          'export const create = (length: number): { length: number } => ({ length });',
          '',
        ].join('\n'),
        'src/dom.ts': [
          "import { sanitize } from './chars';",
          "import type { create } from './index';",
          'const attached = new WeakMap<object, () => void>();',
          'export const attach = (target: object, value: string): string => {',
          '  attached.set(target, () => {});',
          '  return sanitize(value);',
          '};',
          'export type Maker = typeof create;',
          '',
        ].join('\n'),
        'src/index.test.ts': 'throw new Error("a test file must not be built");\n',
      },
    );
    await buildPackage(pkg);
  });

  it('writes an ESM and a CommonJS bundle per entry, and declarations of both flavours', () => {
    const names = files(pkg.dir, 'dist');
    for (const expected of [
      'index.js',
      'index.cjs',
      'dom.js',
      'dom.cjs',
      'index.d.ts',
      'index.d.cts',
      'dom.d.ts',
      'dom.d.cts',
      'chars.d.ts',
      'chars.d.cts',
    ]) {
      assert.ok(names.includes(expected), `${expected} in ${names.join(', ')}`);
    }
    assert.ok(!names.some((name) => name.includes('test')), names.join(', '));
  });

  it('shares code between ESM entries through a chunk, and duplicates only pure code in CommonJS', () => {
    const chunks = files(pkg.dir, 'dist').filter((name) => name.startsWith('chunk-'));
    assert.equal(chunks.length, 1, chunks.join(', '));
    const [chunk] = chunks;
    assert.ok(read(pkg.dir, 'dist/index.js').includes(`./${chunk}`));
    assert.ok(read(pkg.dir, 'dist/dom.js').includes(`./${chunk}`));
    const cjs = ['dist/index.cjs', 'dist/dom.cjs'].map((path) => read(pkg.dir, path));
    assert.ok(cjs.every((text) => text.includes('sanitize')));
    assert.equal(
      cjs.filter((text) => text.includes('new WeakMap<') || /attached\s*=\s*new WeakMap/.test(text))
        .length,
      1,
    );
  });

  it('puts "use strict" in CommonJS only', () => {
    assert.ok(read(pkg.dir, 'dist/index.cjs').startsWith('"use strict";\n'));
    assert.ok(!read(pkg.dir, 'dist/index.js').includes('use strict'));
  });

  it('gives declarations the extension of the module they import', () => {
    assert.match(read(pkg.dir, 'dist/index.d.ts'), /from '\.\/chars\.js'/);
    assert.match(read(pkg.dir, 'dist/index.d.cts'), /from '\.\/chars\.cjs'/);
    assert.match(read(pkg.dir, 'dist/dom.d.ts'), /from '\.\/index\.js'/);
    assert.match(read(pkg.dir, 'dist/dom.d.cts'), /from '\.\/index\.cjs'/);
  });

  it('loads in both module systems with the same exports', async () => {
    const esm = (await import(join(pkg.dir, 'dist/dom.js'))) as Record<string, unknown>;
    const cjs = (await import(join(pkg.dir, 'dist/dom.cjs'))) as Record<string, unknown>;
    assert.equal(typeof esm.attach, 'function');
    assert.equal((cjs.attach as (target: object, value: string) => string)({}, 'a1b2'), '12');
    const core = (await import(join(pkg.dir, 'dist/index.cjs'))) as {
      sanitize: (text: string) => string;
    };
    assert.equal(core.sanitize('x9'), '9');
  });

  it('writes the same bytes wherever the build runs from', async () => {
    const before = [
      'dist/index.js',
      'dist/dom.cjs',
      ...files(pkg.dir, 'dist')
        .filter((name) => name.startsWith('chunk-'))
        .map((name) => `dist/${name}`),
    ];
    const texts = before.map((path) => read(pkg.dir, path));
    assert.ok(texts[0]?.includes('// src/index.ts'), 'module comments are relative to the package');
    const origin = process.cwd();
    process.chdir(tmpdir());
    try {
      await buildPackage(pkg);
    } finally {
      process.chdir(origin);
    }
    assert.equal(process.cwd(), origin);
    assert.deepEqual(
      before.map((path) => read(pkg.dir, path)),
      texts,
    );
  });

  it('removes what an earlier build left behind', async () => {
    write(pkg.dir, 'dist/stale.js', 'export {};\n');
    await buildPackage(pkg);
    assert.ok(!existsSync(join(pkg.dir, 'dist/stale.js')));
  });
});

describe('buildPackage: react (directives and JSX)', () => {
  let pkg: BuildablePackage;

  before(async () => {
    pkg = fixture(
      'react-like',
      'react',
      {
        exports: {
          '.': {
            import: { types: './dist/index.d.ts', default: './dist/index.js' },
            require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
          },
        },
        peerDependencies: { react: '>=19' },
      },
      {
        'src/index.ts': "'use client';\n\nexport { Greeting } from './greeting';\n",
        'src/greeting.tsx': [
          "import { useState } from 'react';",
          'export const Greeting = ({ name }: { readonly name: string }): React.JSX.Element => {',
          '  const [count] = useState(0);',
          '  return <p>{name}{count}</p>;',
          '};',
          '',
        ].join('\n'),
      },
    );
    await buildPackage(pkg);
  });

  it('writes the directive once, as the first statement of both formats', () => {
    for (const path of ['dist/index.js', 'dist/index.cjs']) {
      const text = read(pkg.dir, path);
      assert.ok(text.startsWith('"use client";\n'), path);
      assert.equal(text.split('use client').length - 1, 1, `${path} names the directive once`);
    }
  });

  it('uses the production JSX runtime and keeps peers external', () => {
    const esm = read(pkg.dir, 'dist/index.js');
    assert.match(esm, /from "react\/jsx-runtime"/);
    assert.ok(!esm.includes('jsx-dev-runtime'));
    assert.match(esm, /from "react"/);
    assert.match(read(pkg.dir, 'dist/index.cjs'), /require\("react\/jsx-runtime"\)/);
  });

  it('declares the component with the extension of its module', () => {
    assert.match(read(pkg.dir, 'dist/index.d.cts'), /from '\.\/greeting\.cjs'/);
  });
});

describe('buildPackage: react-native (one file per module)', () => {
  let pkg: BuildablePackage;

  before(async () => {
    pkg = fixture(
      'native-like',
      'react-native',
      {
        exports: {
          '.': {
            import: {
              types: './lib/typescript/module/src/index.d.ts',
              default: './lib/module/index.js',
            },
            require: {
              types: './lib/typescript/commonjs/src/index.d.ts',
              default: './lib/commonjs/index.js',
            },
          },
        },
      },
      {
        'src/index.ts': [
          "export { Cell } from './Cell';",
          "export { warn } from './dev/index';",
          "export type { Props } from './types';",
          '',
        ].join('\n'),
        'src/Cell.tsx': [
          "import type { Props } from './types';",
          'export const Cell = (props: Props): React.JSX.Element => <i>{props.label}</i>;',
          '',
        ].join('\n'),
        'src/dev/index.ts': [
          'export const warn = (message: string): void => {',
          '  if (__DEV__) console.warn(message);',
          '};',
          '',
        ].join('\n'),
        'src/types.ts': 'export interface Props { readonly label: string }\n',
        'src/__tests__/cell.test.tsx': 'throw new Error("a test must not be built");\n',
        'src/globals.d.ts': 'declare const __DEV__: boolean;\n',
      },
    );
    await buildPackage(pkg);
  });

  it('writes the same layout bob wrote: module, commonjs and typescript folders', () => {
    assert.deepEqual(files(pkg.dir, 'lib/module'), [
      'Cell.js',
      'Cell.js.map',
      'dev/index.js',
      'dev/index.js.map',
      'index.js',
      'index.js.map',
      'types.js',
      'types.js.map',
    ]);
    assert.deepEqual(files(pkg.dir, 'lib/commonjs'), [
      'Cell.js',
      'Cell.js.map',
      'dev/index.js',
      'dev/index.js.map',
      'index.js',
      'index.js.map',
      'package.json',
      'types.js',
      'types.js.map',
    ]);
    assert.equal(read(pkg.dir, 'lib/commonjs/package.json').trim(), '{"type":"commonjs"}');
    assert.equal(
      read(pkg.dir, 'lib/typescript/commonjs/package.json').trim(),
      '{"type":"commonjs"}',
    );
    assert.ok(existsSync(join(pkg.dir, 'lib/typescript/module/src/dev/index.d.ts')));
    assert.ok(!existsSync(join(pkg.dir, 'lib/typescript/module/package.json')));
  });

  it('gives relative imports the extension, in JavaScript and in declarations', () => {
    const esm = read(pkg.dir, 'lib/module/index.js');
    assert.match(esm, /from "\.\/Cell\.js"/);
    assert.match(esm, /from "\.\/dev\/index\.js"/);
    assert.match(read(pkg.dir, 'lib/commonjs/index.js'), /require\("\.\/Cell\.js"\)/);
    assert.match(
      read(pkg.dir, 'lib/typescript/module/src/index.d.ts'),
      /from '\.\/dev\/index\.js'/,
    );
    assert.match(read(pkg.dir, 'lib/typescript/commonjs/src/index.d.ts'), /from '\.\/Cell\.js'/);
  });

  it('leaves __DEV__ to the app bundler and compiles JSX with the production runtime', () => {
    assert.match(read(pkg.dir, 'lib/module/dev/index.js'), /if \(__DEV__\)/);
    assert.match(read(pkg.dir, 'lib/module/Cell.js'), /from "react\/jsx-runtime"/);
  });

  it('links source maps to the shipped sources, without embedding them', () => {
    const map = JSON.parse(read(pkg.dir, 'lib/module/dev/index.js.map')) as {
      sources: string[];
      sourcesContent?: unknown;
    };
    assert.deepEqual(map.sources, ['../../../src/dev/index.ts']);
    assert.equal(map.sourcesContent, undefined);
    assert.match(read(pkg.dir, 'lib/module/dev/index.js'), /sourceMappingURL=index\.js\.map/);
  });

  it('builds neither tests nor hand-written declaration files', () => {
    assert.deepEqual(
      listSourceFiles(join(pkg.dir, 'src')).map((path) => path.slice(pkg.dir.length + 1)),
      ['src/Cell.tsx', 'src/dev/index.ts', 'src/index.ts', 'src/types.ts'],
    );
  });
});

describe('buildPackage: failures', () => {
  it('names the missing tsconfig.build.json', async () => {
    const pkg = fixture(
      'no-config',
      'headless',
      { exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } },
      { 'src/index.ts': 'export const a = 1;\n' },
      { buildConfig: false },
    );
    await rejectsBuild(pkg, 'WorkspaceInvalid', 'tsconfig.build.json is missing', 'no-config');
  });

  it('names the file and line of a syntax error', async () => {
    const pkg = fixture(
      'broken',
      'headless',
      { exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } },
      { 'src/index.ts': 'export const a = ;\n' },
    );
    await rejectsBuild(pkg, 'BuildFailed', 'broken', 'index.ts');
  });

  it('reports a type error from the declaration step', async () => {
    const pkg = fixture(
      'untyped',
      'headless',
      { exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } },
      { 'src/index.ts': "export const a: number = 'text';\n" },
    );
    await rejectsBuild(pkg, 'BuildFailed', 'emit declarations', 'untyped', 'TS2322');
  });

  it('refuses a manifest whose source is missing before it writes anything', async () => {
    const pkg = fixture(
      'no-source',
      'headless',
      { exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } },
      { 'README.md': 'x' },
    );
    write(pkg.dir, 'dist/keep.txt', 'previous build');
    await rejectsBuild(pkg, 'WorkspaceInvalid', 'src/index.ts');
    assert.equal(read(pkg.dir, 'dist/keep.txt'), 'previous build');
  });
});

describe('externalsOf', () => {
  it('keeps React out of a React or React Native package even when the manifest forgets the peer', () => {
    assert.deepEqual(externalsOf({}, 'react'), ['react', 'react/*']);
    assert.deepEqual(externalsOf({ peerDependencies: { react: '>=19' } }, 'react-native'), [
      'react',
      'react/*',
      'react-native',
      'react-native/*',
    ]);
  });

  it('lists dependencies, peers and optional dependencies with their subpaths', () => {
    assert.deepEqual(
      externalsOf({
        dependencies: { '@acme/core': '^1' },
        peerDependencies: { react: '>=19' },
        optionalDependencies: { fsevents: '^2' },
        devDependencies: { typescript: '^5' },
      }),
      ['@acme/core', '@acme/core/*', 'fsevents', 'fsevents/*', 'react', 'react/*'],
    );
    assert.deepEqual(externalsOf({}), []);
  });
});
