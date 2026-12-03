/**
 * Builds one package as its `BuildPlan` says (see `build-plan.ts`): JavaScript with `Bun.build`,
 * declarations with `tsc --emitDeclarationOnly`, then the small fixes neither tool makes (file
 * extensions in declaration imports, `"use client"` and `"use strict"` at the top of a file, a
 * `package.json` stub for CommonJS folders, source maps that point at the shipped sources).
 *
 * Choices that are easy to get wrong, and why:
 *  - `target: 'browser'` keeps the output free of Node-only shims; every dependency is external, so
 *    nothing resolves differently per target.
 *  - Bun does not lower syntax: the output keeps the syntax of the sources, and its CommonJS helpers use
 *    `??=` (ES2021). tsdown lowered to ES2020; the shipped files now parse as ES2021 (`notes/bun-build.md`).
 *  - ESM bundles share code through chunks; Bun cannot split CommonJS, so each CommonJS entry holds its
 *    own copy of the code it shares with another entry (pure helpers; see `notes/bun-build.md`).
 *  - JSX is compiled with the production runtime (`react/jsx-runtime`), never `jsx-dev-runtime`.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { rewriteDeclaration } from './build-declarations.ts';
import { blankDirectives, directiveBanner, leadingDirectives } from './build-directives.ts';
import {
  type BuildPlan,
  type DeclarationExtension,
  expectedFiles,
  type FormatPlan,
  planBuild,
  SOURCE_DIR,
} from './build-plan.ts';
import { scriptError } from './errors.ts';
import { run } from './exec.ts';
import type { PackageKind } from './r5n.ts';
import type { WorkspacePackage } from './workspace.ts';

export interface BuildablePackage extends WorkspacePackage {
  readonly r5n: NonNullable<WorkspacePackage['r5n']>;
}

export interface BuiltFile {
  /** Relative to the package. */
  readonly path: string;
  readonly bytes: number;
}

export interface BuildReport {
  readonly packageName: string;
  readonly strategy: BuildPlan['strategy'];
  readonly files: readonly BuiltFile[];
}

const TSCONFIG = 'tsconfig.build.json';
const CODE_FILE = /\.(?:[cm]?tsx?|jsx?)$/;
const DECLARATION_FILE = /\.d\.[cm]?ts$/;
const TEST_FILE = /\.(?:test|spec|test-d)\.[cm]?[jt]sx?$/;
const NOT_SOURCE_DIRS: ReadonlySet<string> = new Set([
  '__tests__',
  '__mocks__',
  '__fixtures__',
  'node_modules',
]);

const failed = (
  pkg: Pick<WorkspacePackage, 'name'>,
  operation: string,
  failure: string,
  input: Readonly<Record<string, unknown>> = {},
  cause?: unknown,
): Error => scriptError('BuildFailed', operation, { package: pkg.name, ...input }, failure, cause);

/**
 * React and React Native must never end up inside a package's own bundle, whatever its manifest says:
 * two copies of React break hooks. The compiled JSX also imports `react/jsx-runtime`.
 */
const IMPLICIT_EXTERNALS: Readonly<Record<PackageKind, readonly string[]>> = {
  headless: [],
  react: ['react'],
  'react-native': ['react', 'react-native'],
};

/** Names a package must not bundle: its dependencies, peers and optional dependencies. */
export const externalsOf = (
  manifest: WorkspacePackage['manifest'],
  kind: PackageKind = 'headless',
): readonly string[] => {
  const declared = ['dependencies', 'peerDependencies', 'optionalDependencies'].flatMap((field) =>
    Object.keys((manifest[field] as Record<string, string> | undefined) ?? {}),
  );
  return [...new Set([...declared, ...IMPLICIT_EXTERNALS[kind]])]
    .sort()
    .flatMap((name) => [name, `${name}/*`]);
};

const loaderOf = (path: string): 'ts' | 'tsx' | 'js' | 'jsx' =>
  path.endsWith('x')
    ? path.includes('.t')
      ? 'tsx'
      : 'jsx'
    : /\.[cm]?ts$/.test(path)
      ? 'ts'
      : 'js';

/** Every source file of a per-file build: not tests, mocks, fixtures or hand-written declarations. */
export const listSourceFiles = (directory: string): readonly string[] =>
  readdirSync(directory, { withFileTypes: true })
    .flatMap((entry): readonly string[] => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return NOT_SOURCE_DIRS.has(entry.name) ? [] : listSourceFiles(path);
      }
      return CODE_FILE.test(entry.name) &&
        !DECLARATION_FILE.test(entry.name) &&
        !TEST_FILE.test(entry.name)
        ? [path]
        : [];
    })
    .sort();

type Plugin = NonNullable<Bun.BuildConfig['plugins']>[number];

/** Blanks the directives of `files`, which the build writes as a banner instead. */
const directivePlugin = (files: ReadonlySet<string>): Plugin => ({
  name: 'move-directives',
  setup: (build) => {
    build.onLoad({ filter: CODE_FILE }, (args) => {
      if (!files.has(args.path)) {
        return undefined;
      }
      return {
        contents: blankDirectives(readFileSync(args.path, 'utf8')),
        loader: loaderOf(args.path),
      };
    });
  },
});

const RESOLVED_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx'] as const;

/**
 * Keeps relative imports out of the bundle and gives them the extension of the output, so every
 * source file becomes one output file that imports its neighbours the way Node, Metro and Jest
 * resolve them (`./Cell` becomes `./Cell.js`).
 */
const relativeImportsPlugin = (extension: string): Plugin => ({
  name: 'relative-imports',
  setup: (build) => {
    build.onResolve({ filter: /^\.{1,2}(?:\/|$)/ }, (args) => {
      const base = resolve(dirname(args.importer), args.path);
      const written = RESOLVED_EXTENSIONS.find((candidate) => args.path.endsWith(candidate));
      const stem = written === undefined ? base : base.slice(0, -written.length);
      const isFile = RESOLVED_EXTENSIONS.some((candidate) => existsSync(stem + candidate));
      const isFolder = RESOLVED_EXTENSIONS.some((candidate) =>
        existsSync(join(stem, `index${candidate}`)),
      );
      if (!isFile && !isFolder) {
        return undefined;
      }
      const specifier = (
        written === undefined ? args.path : args.path.slice(0, -written.length)
      ).replace(/\/$/, '');
      return { path: `${specifier}${isFile ? '' : '/index'}${extension}`, external: true };
    });
  },
});

const describeLog = (log: {
  readonly message: string;
  readonly position?: { readonly file: string; readonly line: number } | null;
}): string =>
  log.position === undefined || log.position === null
    ? log.message
    : `${log.message} (${log.position.file}:${log.position.line})`;

interface Bundle {
  readonly sources: readonly string[];
  readonly banner: string;
}

/** Entries are built together unless their directives differ: a banner belongs to a whole build. */
const groupByDirectives = (sources: readonly string[]): readonly Bundle[] => {
  const groups = new Map<string, string[]>();
  for (const source of sources) {
    const key = directiveBanner(leadingDirectives(readFileSync(source, 'utf8')));
    groups.set(key, [...(groups.get(key) ?? []), source]);
  }
  return [...groups.entries()].map(([banner, files]) => ({ banner, sources: files }));
};

/**
 * Runs `action` with `directory` as the working directory. Bun writes a `// <path>` comment above each
 * module, relative to the working directory, and hashes the chunks of that text: building from the
 * repository root and from the package folder would otherwise ship different bytes and file names.
 */
const inDirectory = async <T>(directory: string, action: () => Promise<T>): Promise<T> => {
  const previous = process.cwd();
  process.chdir(directory);
  try {
    return await action();
  } finally {
    process.chdir(previous);
  }
};

const buildFormat = async (
  pkg: BuildablePackage,
  plan: BuildPlan,
  format: FormatPlan,
): Promise<void> => {
  const sourceDir = join(pkg.dir, SOURCE_DIR);
  const modules = plan.strategy === 'modules';
  const sources = modules
    ? listSourceFiles(sourceDir)
    : format.entries.map((entry) => join(pkg.dir, entry.source));
  const usesJsx = pkg.r5n.kind !== 'headless';
  for (const group of groupByDirectives(sources)) {
    const banner = `${group.banner}${format.format === 'cjs' ? '"use strict";\n' : ''}`;
    const result = await inDirectory(pkg.dir, () =>
      Bun.build({
        entrypoints: [...group.sources],
        root: sourceDir,
        outdir: join(pkg.dir, format.outDir),
        target: 'browser',
        format: format.format,
        splitting: !modules && format.format === 'esm' && group.sources.length > 1,
        external: [...externalsOf(pkg.manifest, pkg.r5n.kind)],
        naming: {
          entry: `[dir]/[name]${format.extension}`,
          chunk: `chunk-[hash]${format.extension}`,
        },
        ...(banner === '' ? {} : { banner }),
        ...(usesJsx ? { jsx: { runtime: 'automatic' as const, development: false } } : {}),
        env: 'disable',
        minify: false,
        sourcemap: plan.sourceMaps ? 'linked' : 'none',
        plugins: [
          directivePlugin(new Set(group.sources)),
          ...(modules ? [relativeImportsPlugin(format.extension)] : []),
        ],
        throw: false,
      }),
    );
    if (!result.success) {
      throw failed(
        pkg,
        `bundle ${format.format}`,
        result.logs.map(describeLog).join('\n') || 'Bun.build failed without a message',
        { outDir: format.outDir },
      );
    }
  }
};

/**
 * Drops `sourcesContent` (the sources ship with the package) and makes every `sources` entry relative
 * to its own map file. Bun writes them relative to the output folder, which is wrong for a map in a
 * subfolder; a source that resolves nowhere inside the package fails the build.
 */
const tidySourceMaps = (pkg: BuildablePackage, outDir: string): void => {
  const walk = (current: string): readonly string[] =>
    readdirSync(current, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(join(current, entry.name))
        : entry.name.endsWith('.map')
          ? [join(current, entry.name)]
          : [],
    );
  const isInside = (path: string): boolean => !relative(pkg.dir, path).startsWith('..');
  for (const mapPath of walk(outDir)) {
    const map = JSON.parse(readFileSync(mapPath, 'utf8')) as {
      sources?: string[];
      sourcesContent?: unknown;
    };
    delete map.sourcesContent;
    map.sources = (map.sources ?? []).map((source) => {
      const candidates = [resolve(dirname(mapPath), source), resolve(outDir, source)];
      const found = candidates.find((path) => isInside(path) && existsSync(path));
      if (source.startsWith('/') || found === undefined) {
        throw failed(
          pkg,
          'write source maps',
          `${relative(pkg.dir, mapPath)} points at ${source}, which is not a file inside the package`,
        );
      }
      return relative(dirname(mapPath), found).split(sep).join('/');
    });
    writeFileSync(mapPath, `${JSON.stringify(map)}\n`);
  }
};

const walkFiles = (directory: string): readonly string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walkFiles(join(directory, entry.name)) : [join(directory, entry.name)],
  );

const SCRIPT_OF_DECLARATION: Readonly<Record<DeclarationExtension, '.js' | '.cjs' | '.mjs'>> = {
  '.d.ts': '.js',
  '.d.cts': '.cjs',
  '.d.mts': '.mjs',
};

const writeStub = (directory: string): void => {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'package.json'), '{"type":"commonjs"}\n');
};

const emitDeclarations = (pkg: BuildablePackage, plan: BuildPlan): void => {
  const config = join(pkg.dir, TSCONFIG);
  if (!existsSync(config)) {
    throw scriptError(
      'WorkspaceInvalid',
      'emit declarations',
      { package: pkg.name, file: relative(pkg.dir, config) },
      `${TSCONFIG} is missing: it must set emitDeclarationOnly, rootDir and exclude the tests`,
    );
  }
  const { compile, flavours, keepTs, copies } = plan.declarations;
  const outDir = join(pkg.dir, compile.dir);
  const tsc = run(process.execPath, ['x', '--bun', 'tsc', '-p', TSCONFIG, '--outDir', outDir], {
    cwd: pkg.dir,
    operation: `emit declarations of ${pkg.name}`,
    allowFailure: true,
  });
  if (tsc.exitCode !== 0) {
    const report = `${tsc.stdout}${tsc.stderr}`.trim().split('\n').slice(0, 40).join('\n');
    throw failed(pkg, 'emit declarations', `tsc exited with ${tsc.exitCode}\n${report}`, {
      config: TSCONFIG,
    });
  }
  const declarations = walkFiles(outDir).filter((file) => /\.d\.ts$/.test(file));
  const known = new Set(declarations.map((file) => relative(outDir, file).replace(/\.d\.ts$/, '')));
  for (const file of declarations) {
    const text = readFileSync(file, 'utf8');
    const directory = dirname(relative(outDir, file));
    for (const extension of ['.d.ts', ...flavours] as const) {
      const rewritten = rewriteDeclaration(text, {
        directory,
        extension: SCRIPT_OF_DECLARATION[extension],
        hasDeclaration: (path) => known.has(path),
        file: relative(pkg.dir, file),
      });
      writeFileSync(extension === '.d.ts' ? file : file.replace(/\.d\.ts$/, extension), rewritten);
    }
    if (!keepTs) {
      rmSync(file);
    }
  }
  if (compile.stubType !== undefined) {
    writeStub(outDir);
  }
  for (const copy of copies) {
    const target = join(pkg.dir, copy.dir);
    for (const file of walkFiles(outDir)) {
      const destination = join(target, relative(outDir, file));
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(file, destination);
    }
    if (copy.stubType !== undefined) {
      writeStub(target);
    }
  }
};

const removeSafely = (pkg: BuildablePackage, directory: string): void => {
  const target = resolve(pkg.dir, directory);
  if (relative(pkg.dir, target).startsWith('..') || target === pkg.dir) {
    throw failed(pkg, 'clean the output', `${directory} is not inside the package`);
  }
  rmSync(target, { recursive: true, force: true });
};

const reportFiles = (pkg: BuildablePackage, plan: BuildPlan): readonly BuiltFile[] =>
  plan.cleanDirs
    .flatMap((directory) =>
      existsSync(join(pkg.dir, directory)) ? walkFiles(join(pkg.dir, directory)) : [],
    )
    .map((file) => ({ path: relative(pkg.dir, file), bytes: statSync(file).size }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));

/** Builds `pkg` and returns what it wrote. Throws `WorkspaceInvalid` or `BuildFailed`. */
export const buildPackage = async (pkg: BuildablePackage): Promise<BuildReport> => {
  const plan = planBuild({
    name: pkg.name,
    kind: pkg.r5n.kind,
    manifest: pkg.manifest,
    exists: (path) => existsSync(join(pkg.dir, path)),
  });
  for (const directory of plan.cleanDirs) {
    removeSafely(pkg, directory);
  }
  for (const format of plan.formats) {
    await buildFormat(pkg, plan, format);
    if (plan.sourceMaps) {
      tidySourceMaps(pkg, join(pkg.dir, format.outDir));
    }
    if (format.stubType !== undefined) {
      writeStub(join(pkg.dir, format.outDir));
    }
  }
  emitDeclarations(pkg, plan);
  const missing = expectedFiles(plan).filter((file) => !existsSync(join(pkg.dir, file)));
  if (missing.length > 0) {
    throw failed(pkg, 'check the output', `the build did not write ${missing.join(', ')}`, {
      missing,
    });
  }
  return { packageName: pkg.name, strategy: plan.strategy, files: reportFiles(pkg, plan) };
};
