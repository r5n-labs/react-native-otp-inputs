/**
 * Measures the size budgets of `r5n.size` (see `size-budget.ts`): each budget bundles the built files
 * of a package the way an app's bundler would (one ES module, minified, peers and the package's own
 * dependencies left out, workspace packages counted only when `include` lists them) and compares the
 * gzipped size (level 9) with the limit.
 *
 * React Native packages are measured as the release build of an app sees them: Metro replaces `__DEV__`
 * with `false`, so the development warnings and anything behind `if (__DEV__)` are dropped.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { scriptError } from './errors.ts';
import type { PackageKind } from './r5n.ts';
import type { SizeBudget, SizeEntry } from './size-budget.ts';
import type { WorkspacePackage } from './workspace.ts';

export interface SizeResult {
  readonly packageName: string;
  readonly budget: SizeBudget;
  /** Minified and gzipped bytes. */
  readonly size: number;
  readonly passed: boolean;
}

const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;

const dependencyNames = (pkg: Pick<WorkspacePackage, 'manifest'>): readonly string[] =>
  DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys((pkg.manifest[field] as Record<string, string> | undefined) ?? {}),
  );

/**
 * What stays out of a budget's bundle: everything the package (and every included package) depends
 * on, except the included packages themselves. A name also covers its subpaths (`react/jsx-runtime`).
 */
export const sizeExternals = (
  pkg: Pick<WorkspacePackage, 'manifest'>,
  included: readonly Pick<WorkspacePackage, 'manifest'>[],
  include: readonly string[],
): readonly string[] => {
  const names = [pkg, ...included]
    .flatMap(dependencyNames)
    .filter((name) => !include.includes(name));
  return [...new Set(names)].sort().flatMap((name) => [name, `${name}/*`]);
};

const entryStatement = (entry: SizeEntry, path: string): string =>
  entry.exports === undefined
    ? `export * from ${JSON.stringify(path)};`
    : `export { ${entry.exports.join(', ')} } from ${JSON.stringify(path)};`;

/** The module that imports what a budget measures, so shared code of several files counts once. */
export const sizeEntrySource = (entries: readonly SizeEntry[], directory: string): string =>
  `${entries.map((entry) => entryStatement(entry, join(directory, entry.file))).join('\n')}\n`;

export const gzipSize = (bytes: Uint8Array): number => gzipSync(bytes, { level: 9 }).length;

/** Whether a measured size stays within the limit. */
export const withinLimit = (budget: Pick<SizeBudget, 'limit'>, size: number): boolean =>
  size <= budget.limit;

const failure = (pkg: Pick<WorkspacePackage, 'name'>, budget: SizeBudget, reason: string): Error =>
  scriptError(
    'BuildFailed',
    'measure a size budget',
    { package: pkg.name, budget: budget.name },
    reason,
  );

export interface Measurable {
  readonly pkg: WorkspacePackage & { readonly kind: PackageKind };
  readonly budget: SizeBudget;
  /** Workspace packages named by `budget.include`. */
  readonly included: readonly WorkspacePackage[];
}

/** Bundles one budget with `Bun.build` and returns the gzipped size of the output. */
export const measureBudget = async ({ pkg, budget, included }: Measurable): Promise<number> => {
  for (const entry of budget.entries) {
    if (!existsSync(join(pkg.dir, entry.file))) {
      throw failure(
        pkg,
        budget,
        `${entry.file} does not exist: build the package first (bun tools/build.ts)`,
      );
    }
  }
  const [only] = budget.entries;
  const wholeFile = budget.entries.length === 1 && only !== undefined && only.exports === undefined;
  const virtual = join(pkg.dir, '.size-entry.js');
  const entrypoint = wholeFile && only !== undefined ? join(pkg.dir, only.file) : virtual;
  const result = await Bun.build({
    entrypoints: [entrypoint],
    ...(wholeFile ? {} : { files: { [virtual]: sizeEntrySource(budget.entries, pkg.dir) } }),
    target: 'browser',
    format: 'esm',
    splitting: false,
    minify: true,
    sourcemap: 'none',
    env: 'disable',
    external: [...sizeExternals(pkg, included, budget.include)],
    define: pkg.kind === 'react-native' ? { __DEV__: 'false' } : {},
    throw: false,
  });
  const [output] = result.outputs;
  if (!result.success || output === undefined) {
    throw failure(
      pkg,
      budget,
      result.logs.map((log) => log.message).join('\n') || 'Bun.build produced no output',
    );
  }
  return gzipSize(new Uint8Array(await output.arrayBuffer()));
};

const kb = (bytes: number): string => `${(bytes / 1000).toFixed(2)} kB`;

/** An aligned table of results, one row per budget. */
export const formatSizeTable = (results: readonly SizeResult[]): string => {
  const rows = results.map((result) => [
    result.packageName,
    result.budget.name,
    kb(result.size),
    result.budget.limitText,
    `${Math.round((1 - result.size / result.budget.limit) * 100)}%`,
    result.passed ? 'ok' : 'OVER',
  ]);
  const header = ['package', 'budget', 'size', 'limit', 'headroom', ''];
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]?.length ?? 0)),
  );
  const line = (row: readonly string[]): string =>
    row
      .map((cell, column) =>
        column < 2 || column === 5
          ? cell.padEnd(widths[column] ?? 0)
          : cell.padStart(widths[column] ?? 0),
      )
      .join('  ')
      .trimEnd();
  return [line(header), ...rows.map(line)].join('\n');
};

/** The machine-readable form printed by `--json`. */
export const sizeJson = (results: readonly SizeResult[]): string =>
  JSON.stringify(
    results.map((result) => ({
      package: result.packageName,
      name: result.budget.name,
      size: result.size,
      limit: result.budget.limit,
      passed: result.passed,
    })),
    null,
    2,
  );
