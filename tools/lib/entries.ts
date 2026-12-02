/**
 * Checks of the built entry points that need no framework: which files `exports` promises, whether
 * the files they import exist (a per-file build can break a relative specifier), whether the ESM and
 * CommonJS builds export the same names, and whether a `"use client"` directive is still the first
 * statement. `tools/check-entries.ts` runs them on packed tarballs under Node and Bun.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { leadingDirectives } from './build-directives.ts';
import { type ExportTarget, exportTargets } from './build-plan.ts';
import type { PackageManifest } from './workspace.ts';

export type EntryFormat = 'esm' | 'cjs';

export interface EntryPoint {
  /** What a consumer writes: `@r5n/otp-core/dom`. */
  readonly specifier: string;
  readonly format: EntryFormat;
  /** The file `exports` maps it to, relative to the package. */
  readonly file: string;
}

const isScript = (path: string): boolean => /\.(?:js|cjs|mjs)$/.test(path);

const formatOf = (target: ExportTarget): EntryFormat | undefined =>
  target.conditions.includes('require')
    ? 'cjs'
    : target.conditions.includes('import')
      ? 'esm'
      : undefined;

/** The JavaScript entries behind `import` and `require` conditions of `exports`, in manifest order. */
export const entryPoints = (name: string, manifest: PackageManifest): readonly EntryPoint[] =>
  exportTargets(manifest).flatMap((target): EntryPoint[] => {
    const format = formatOf(target);
    if (format === undefined || !isScript(target.path)) {
      return [];
    }
    return [
      {
        specifier: target.subpath === '.' ? name : `${name}${target.subpath.slice(1)}`,
        format,
        file: posix.normalize(target.path).replace(/^\.\//, ''),
      },
    ];
  });

const isRelative = (specifier: string): boolean =>
  specifier.startsWith('./') || specifier.startsWith('../');

/** The relative modules a JavaScript file imports, re-exports or requires. */
export const relativeImports = (code: string): readonly string[] =>
  new Bun.Transpiler({ loader: 'js' })
    .scanImports(code)
    .map((entry) => entry.path)
    .filter(isRelative);

export interface BrokenImport {
  readonly file: string;
  readonly specifier: string;
}

/**
 * Relative imports that point at no file. `files` maps a path relative to the package to the file's
 * code; a specifier must name the file exactly (Node's ES module resolution adds no extension).
 */
export const brokenImports = (files: ReadonlyMap<string, string>): readonly BrokenImport[] =>
  [...files.entries()]
    .filter(([file]) => isScript(file))
    .flatMap(([file, code]) =>
      relativeImports(code)
        .filter((specifier) => !files.has(posix.join(posix.dirname(file), specifier)))
        .map((specifier) => ({ file, specifier })),
    );

/** Export names of a loaded module, without `default` and the CommonJS interop marker. */
export const exportNames = (loaded: Readonly<Record<string, unknown>>): readonly string[] =>
  Object.keys(loaded)
    .filter((name) => name !== 'default' && name !== '__esModule')
    .sort();

/** Names exported by one format and not the other. */
export const parityDifferences = (
  esm: readonly string[],
  cjs: readonly string[],
): { readonly onlyEsm: readonly string[]; readonly onlyCjs: readonly string[] } => ({
  onlyEsm: esm.filter((name) => !cjs.includes(name)),
  onlyCjs: cjs.filter((name) => !esm.includes(name)),
});

/**
 * Whether the directives a source declares are the first statements of its built entry. Returns the
 * missing ones (an empty array when the entry is right).
 */
export const missingDirectives = (source: string, built: string): readonly string[] => {
  const present = new Set(leadingDirectives(built));
  return leadingDirectives(source).filter((directive) => !present.has(directive));
};

/** Every file under `directory`, as paths relative to it (with `/`), sorted. */
export const listFiles = (directory: string): readonly string[] =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split('\\').join('/'))
    .sort();

/** The text of every file under `directory`, keyed by the path relative to it. */
export const readTree = (directory: string): ReadonlyMap<string, string> =>
  new Map(listFiles(directory).map((file) => [file, readFileSync(join(directory, file), 'utf8')]));

/** The folder a packed package unpacks into inside a consumer's `node_modules`. */
export const installPath = (consumer: string, name: string): string =>
  join(consumer, 'node_modules', ...name.split('/'));
