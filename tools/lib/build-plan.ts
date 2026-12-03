/**
 * What `tools/build.ts` builds for a package, derived from its manifest and nothing else: the
 * `exports` map names every file that must exist, its `r5n.kind` says how to make them.
 *
 *   bundle    `headless` and `react` packages. One bundle per entry and format (`dist/index.js`,
 *             `dist/index.cjs`) and declarations next to them as `.d.ts` and `.d.cts`. The source of
 *             `<outRoot>/<name>.js` is `src/<name>.ts`.
 *   modules   `react-native` packages. One output file per source file, as Metro and Jest want it
 *             (`lib/module/*.js`, `lib/commonjs/*.js`), source maps, and declarations under
 *             `lib/typescript`. The source of `<outDir>/<name>.js` is `src/<name>.ts`.
 *
 * Planning is pure (the file system is a parameter), so it is tested against plain manifests.
 */
import { posix } from 'node:path';
import { scriptError } from './errors.ts';
import type { PackageKind } from './r5n.ts';
import type { PackageManifest } from './workspace.ts';

export type ModuleFormat = 'esm' | 'cjs';
export type BuildStrategy = 'bundle' | 'modules';
export type DeclarationExtension = '.d.ts' | '.d.cts' | '.d.mts';
export type ScriptExtension = '.js' | '.cjs' | '.mjs';

export const STRATEGY_OF_KIND: Readonly<Record<PackageKind, BuildStrategy>> = {
  headless: 'bundle',
  react: 'bundle',
  'react-native': 'modules',
};

/** The folder of the TypeScript sources, relative to the package. */
export const SOURCE_DIR = 'src';

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx'] as const;
const DECLARATION_EXTENSIONS: readonly DeclarationExtension[] = ['.d.ts', '.d.cts', '.d.mts'];
const SCRIPT_EXTENSIONS: readonly ScriptExtension[] = ['.js', '.cjs', '.mjs'];

/** One built module: `source` becomes `output` (both relative to the package, with `/`). */
export interface BuildEntry {
  /** Name without extension, relative to the output folder: `index`, `dom`. */
  readonly name: string;
  readonly source: string;
  readonly output: string;
}

export interface FormatPlan {
  readonly format: ModuleFormat;
  readonly extension: ScriptExtension;
  /** Folder of the output files, relative to the package. */
  readonly outDir: string;
  readonly entries: readonly BuildEntry[];
  /** `commonjs` when `outDir` needs a `package.json` stub (CommonJS `.js` inside an ES module package). */
  readonly stubType: 'commonjs' | undefined;
}

export interface DeclarationCopy {
  /** Folder that receives a copy of the declarations, relative to the package. */
  readonly dir: string;
  readonly stubType: 'commonjs' | undefined;
}

export interface DeclarationPlan {
  /** Where `tsc` writes the declarations. */
  readonly compile: DeclarationCopy;
  /** Whether the `.d.ts` files stay (an export names one); they are always the source of the others. */
  readonly keepTs: boolean;
  /** Other flavours written next to the `.d.ts` files in `compile.dir`. */
  readonly flavours: readonly Exclude<DeclarationExtension, '.d.ts'>[];
  /** Folders that receive a copy of `compile.dir` (React Native keeps one per module format). */
  readonly copies: readonly DeclarationCopy[];
  /** The declaration files the manifest names, relative to the package. */
  readonly expected: readonly string[];
}

export interface BuildPlan {
  readonly packageName: string;
  readonly strategy: BuildStrategy;
  readonly formats: readonly FormatPlan[];
  readonly declarations: DeclarationPlan;
  /** Folders removed before building, relative to the package. */
  readonly cleanDirs: readonly string[];
  /** Whether the JavaScript gets linked source maps that point at the shipped sources. */
  readonly sourceMaps: boolean;
}

/** A path from `exports`, with the subpath and conditions that lead to it. */
export interface ExportTarget {
  readonly subpath: string;
  readonly conditions: readonly string[];
  readonly path: string;
}

export interface PlanInput {
  readonly name: string;
  readonly kind: PackageKind;
  readonly manifest: PackageManifest;
  /** Whether a file of the package exists, given a path relative to the package. */
  readonly exists: (path: string) => boolean;
}

const invalid = (
  name: string,
  failure: string,
  input: Readonly<Record<string, unknown>> = {},
): Error => scriptError('WorkspaceInvalid', 'plan the build', { package: name, ...input }, failure);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const declarationExtensionOf = (path: string): DeclarationExtension | undefined =>
  DECLARATION_EXTENSIONS.find((extension) => path.endsWith(extension));

const scriptExtensionOf = (path: string): ScriptExtension | undefined =>
  declarationExtensionOf(path) === undefined
    ? SCRIPT_EXTENSIONS.find((extension) => path.endsWith(extension))
    : undefined;

const collect = (
  value: unknown,
  subpath: string,
  conditions: readonly string[],
  into: ExportTarget[],
): void => {
  if (typeof value === 'string') {
    into.push({ subpath, conditions, path: value });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value as unknown[]) {
      collect(item, subpath, conditions, into);
    }
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('.')) {
      collect(child, key, conditions, into);
    } else {
      collect(child, subpath, [...conditions, key], into);
    }
  }
};

/** Every file path in the `exports` field, with its subpath and conditions. */
export const exportTargets = (manifest: PackageManifest): readonly ExportTarget[] => {
  const targets: ExportTarget[] = [];
  collect(manifest.exports, '.', [], targets);
  return targets;
};

/** `./dist/a.js` to `dist/a.js`; rejects anything that leaves the package. */
const relativePath = (name: string, target: ExportTarget): string => {
  const normal = posix.normalize(target.path);
  if (normal.startsWith('/') || normal === '..' || normal.startsWith('../')) {
    throw invalid(name, 'an export target must stay inside the package', {
      subpath: target.subpath,
      target: target.path,
    });
  }
  return normal.replace(/^\.\//, '');
};

const firstSegment = (path: string): string => path.split('/')[0] ?? path;

const stripExtension = (path: string, extension: string): string =>
  path.slice(0, path.length - extension.length);

const sourceFor = (input: PlanInput, name: string, target: ExportTarget): string => {
  const candidates = SOURCE_EXTENSIONS.map((extension) =>
    posix.join(SOURCE_DIR, `${name}${extension}`),
  );
  const found = candidates.find((candidate) => input.exists(candidate));
  if (found === undefined) {
    throw invalid(
      input.name,
      `no source file builds ${target.path}: looked for ${candidates.join(', ')}`,
      { subpath: target.subpath },
    );
  }
  return found;
};

/**
 * `.cjs` and `.mjs` fix the format; a `.js` file is what the condition that leads to it says
 * (`require` is CommonJS, `import` is ESM), and otherwise what the package `type` says.
 */
const formatOfScript = (
  extension: ScriptExtension,
  target: ExportTarget,
  manifest: PackageManifest,
): ModuleFormat =>
  extension === '.cjs'
    ? 'cjs'
    : extension === '.mjs'
      ? 'esm'
      : target.conditions.includes('require')
        ? 'cjs'
        : target.conditions.includes('import')
          ? 'esm'
          : manifest.type === 'module'
            ? 'esm'
            : 'cjs';

/** Declarations follow the condition that leads to them: `require` is CommonJS, `import` is ESM. */
const formatOfDeclaration = (target: ExportTarget, manifest: PackageManifest): ModuleFormat =>
  target.path.endsWith('.d.cts') || target.conditions.includes('require')
    ? 'cjs'
    : target.path.endsWith('.d.mts') || target.conditions.includes('import')
      ? 'esm'
      : manifest.type === 'module'
        ? 'esm'
        : 'cjs';

/** CommonJS `.js` (or `.d.ts`) files in an ES module package need a `{ "type": "commonjs" }` stub. */
const stubTypeOf = (
  manifest: PackageManifest,
  format: ModuleFormat,
  extension: string,
): 'commonjs' | undefined =>
  manifest.type === 'module' && format === 'cjs' && extension !== '.cjs' && extension !== '.d.cts'
    ? 'commonjs'
    : undefined;

interface ScriptTarget {
  readonly target: ExportTarget;
  readonly path: string;
  readonly extension: ScriptExtension;
  readonly format: ModuleFormat;
}

/** The JavaScript files the build must make: not the sources a condition may point at. */
const scriptTargets = (input: PlanInput): readonly ScriptTarget[] =>
  exportTargets(input.manifest).flatMap((target): ScriptTarget[] => {
    const extension = scriptExtensionOf(target.path);
    if (extension === undefined) {
      return [];
    }
    const path = relativePath(input.name, target);
    return firstSegment(path) === SOURCE_DIR
      ? []
      : [{ target, path, extension, format: formatOfScript(extension, target, input.manifest) }];
  });

const uniquePaths = <Item extends { readonly path: string }>(
  items: readonly Item[],
): readonly Item[] => [...new Map(items.map((item) => [item.path, item] as const)).values()];

const FORMATS: readonly ModuleFormat[] = ['esm', 'cjs'];

/** Groups the script targets by format; one folder and one extension per format. */
const formatPlans = (
  input: PlanInput,
  scripts: readonly ScriptTarget[],
  nameOf: (script: ScriptTarget, outDir: string) => string,
  outDirOf: (scripts: readonly ScriptTarget[]) => string,
): readonly FormatPlan[] =>
  FORMATS.flatMap((format): FormatPlan[] => {
    const own = uniquePaths(scripts.filter((script) => script.format === format));
    const [first] = own;
    if (first === undefined) {
      return [];
    }
    const extensions = new Set(own.map((script) => script.extension));
    if (extensions.size > 1) {
      throw invalid(
        input.name,
        `the ${format} outputs must share one extension (found ${[...extensions].join(', ')})`,
      );
    }
    const outDir = outDirOf(own);
    return [
      {
        format,
        extension: first.extension,
        outDir,
        entries: own.map((script) => {
          const name = nameOf(script, outDir);
          return { name, source: sourceFor(input, name, script.target), output: script.path };
        }),
        stubType: stubTypeOf(input.manifest, format, first.extension),
      },
    ];
  });

const declarationTargets = (
  input: PlanInput,
): readonly (ExportTarget & { readonly file: string })[] =>
  exportTargets(input.manifest)
    .filter((target) => declarationExtensionOf(target.path) !== undefined)
    .map((target) => ({ ...target, file: relativePath(input.name, target) }));

const planBundle = (input: PlanInput): BuildPlan => {
  const scripts = scriptTargets(input);
  const loose = scripts.find((script) => !script.path.includes('/'));
  if (loose !== undefined) {
    throw invalid(
      input.name,
      `${loose.target.path} must live in an output folder such as ./dist, not at the package root`,
      { subpath: loose.target.subpath },
    );
  }
  const roots = [...new Set(scripts.map((script) => firstSegment(script.path)))].sort();
  const [outRoot] = roots;
  if (outRoot === undefined) {
    throw invalid(input.name, 'the "exports" field names no JavaScript file to build');
  }
  if (roots.length > 1) {
    throw invalid(
      input.name,
      `every JavaScript export must live in one output folder (found ${roots.join(', ')})`,
    );
  }
  const formats = formatPlans(
    input,
    scripts,
    (script) => stripExtension(script.path, script.extension).slice(outRoot.length + 1),
    () => outRoot,
  );
  const types = declarationTargets(input);
  if (types.length === 0) {
    throw invalid(
      input.name,
      'the "exports" field names no declaration file (a "types" condition)',
    );
  }
  const outside = types.find((type) => firstSegment(type.file) !== outRoot);
  if (outside !== undefined) {
    throw invalid(input.name, `declaration ${outside.path} must live in ./${outRoot}`, {
      subpath: outside.subpath,
    });
  }
  const extensions = new Set(types.flatMap((type) => declarationExtensionOf(type.path) ?? []));
  return {
    packageName: input.name,
    strategy: 'bundle',
    formats,
    declarations: {
      compile: { dir: outRoot, stubType: undefined },
      keepTs: extensions.has('.d.ts'),
      flavours: DECLARATION_EXTENSIONS.filter(
        (extension): extension is Exclude<DeclarationExtension, '.d.ts'> =>
          extension !== '.d.ts' && extensions.has(extension),
      ),
      copies: [],
      expected: [...new Set(types.map((type) => type.file))].sort(),
    },
    cleanDirs: [outRoot],
    sourceMaps: false,
  };
};

const planModules = (input: PlanInput): BuildPlan => {
  const scripts = scriptTargets(input);
  const formats = formatPlans(
    input,
    scripts,
    (script) => posix.basename(stripExtension(script.path, script.extension)),
    (own) => {
      const dirs = [...new Set(own.map((script) => posix.dirname(script.path)))];
      const [dir] = dirs;
      if (dir === undefined || dirs.length > 1) {
        throw invalid(
          input.name,
          `the outputs of one module format must share a folder (found ${dirs.join(', ')})`,
        );
      }
      return dir;
    },
  );
  if (formats.length === 0) {
    throw invalid(input.name, 'the "exports" field names no JavaScript file to build');
  }
  const types = declarationTargets(input);
  if (types.length === 0) {
    throw invalid(
      input.name,
      'the "exports" field names no declaration file (a "types" condition)',
    );
  }
  // `tsc` writes `<dir>/src/<name>.d.ts` for `src/<name>.ts`, so the folder is what precedes that.
  const roots = types.map((type) => {
    const name = posix.basename(stripExtension(type.file, declarationExtensionOf(type.path) ?? ''));
    const tail = `/${SOURCE_DIR}/${name}.d.ts`;
    if (!type.file.endsWith(tail)) {
      throw invalid(
        input.name,
        `declaration ${type.path} must end with ${tail.slice(1)}: tsc writes it under the package-relative path of its source`,
        { subpath: type.subpath },
      );
    }
    return {
      dir: type.file.slice(0, type.file.length - tail.length),
      stubType: stubTypeOf(input.manifest, formatOfDeclaration(type, input.manifest), '.d.ts'),
    };
  });
  const [first, ...others] = [...new Map(roots.map((root) => [root.dir, root] as const)).values()];
  if (first === undefined) {
    throw invalid(input.name, 'no declaration folder found');
  }
  return {
    packageName: input.name,
    strategy: 'modules',
    formats,
    declarations: {
      compile: first,
      keepTs: true,
      flavours: [],
      copies: others,
      expected: [...new Set(types.map((type) => type.file))].sort(),
    },
    cleanDirs: [
      ...new Set(
        [...formats.map((format) => format.outDir), ...roots.map((root) => root.dir)].map(
          firstSegment,
        ),
      ),
    ].sort(),
    sourceMaps: true,
  };
};

/** The plan for a package, or a `WorkspaceInvalid` error that names what the manifest lacks. */
export const planBuild = (input: PlanInput): BuildPlan => {
  const plan = STRATEGY_OF_KIND[input.kind] === 'bundle' ? planBundle(input) : planModules(input);
  const unsafe = plan.cleanDirs.find(
    (dir) => dir === '' || dir === '.' || dir === SOURCE_DIR || dir === 'node_modules',
  );
  if (unsafe !== undefined) {
    throw invalid(
      input.name,
      `refusing to clean "${unsafe}": build outputs must not share a folder with the sources`,
    );
  }
  return plan;
};

/** Every file the manifest promises that this build makes (JavaScript and declarations). */
export const expectedFiles = (plan: BuildPlan): readonly string[] =>
  [
    ...plan.formats.flatMap((format) => format.entries.map((entry) => entry.output)),
    ...plan.declarations.expected,
  ].sort();
