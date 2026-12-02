import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { scriptError } from './errors.ts';

export const repoRoot: string = resolve(import.meta.dirname, '..', '..');

export type DependencyMap = Readonly<Record<string, string>>;

export interface PackageManifest {
  readonly name?: string;
  readonly version?: string;
  readonly private?: boolean;
  readonly workspaces?: readonly string[];
  readonly repository?: string | { readonly url?: string };
  readonly dependencies?: DependencyMap;
  readonly devDependencies?: DependencyMap;
  readonly peerDependencies?: DependencyMap;
  readonly optionalDependencies?: DependencyMap;
  readonly [field: string]: unknown;
}

export interface WorkspacePackage {
  readonly name: string;
  readonly version: string;
  readonly isPrivate: boolean;
  /** Absolute path. */
  readonly dir: string;
  /** Path relative to the repository root, for messages. */
  readonly relativeDir: string;
  readonly manifest: PackageManifest;
}

export const DEPENDENCY_FIELDS = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
  'devDependencies',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const readJson = (path: string, operation: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw scriptError('WorkspaceInvalid', operation, { path }, 'cannot read JSON', error);
  }
};

export const readManifest = (path: string, operation: string): PackageManifest => {
  const value = readJson(path, operation);
  if (!isRecord(value)) {
    throw scriptError('WorkspaceInvalid', operation, { path }, 'package.json is not an object');
  }
  return value as PackageManifest;
};

export const rootManifest = (): PackageManifest =>
  readManifest(join(repoRoot, 'package.json'), 'read root manifest');

/** `owner/name` from the root `repository` field, the single source of the GitHub repository. */
export const githubRepository = (): string => {
  const { repository } = rootManifest();
  const url = typeof repository === 'string' ? repository : repository?.url;
  const match = url?.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/);
  if (match?.[1] === undefined) {
    throw scriptError(
      'WorkspaceInvalid',
      'read GitHub repository',
      { repository: url ?? '' },
      'root package.json "repository" must point to github.com/<owner>/<name>',
    );
  }
  return match[1];
};

const expandWorkspacePattern = (pattern: string): readonly string[] => {
  if (!pattern.includes('*')) {
    return [join(repoRoot, pattern)];
  }
  if (!pattern.endsWith('/*') || pattern.slice(0, -2).includes('*')) {
    throw scriptError(
      'WorkspaceInvalid',
      'expand workspaces',
      { pattern },
      'only "dir" and "dir/*" patterns are supported',
    );
  }
  const parent = join(repoRoot, pattern.slice(0, -2));
  return readdirSync(parent, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(parent, entry.name));
};

export const listWorkspacePackages = (): readonly WorkspacePackage[] => {
  const patterns = rootManifest().workspaces ?? [];
  return patterns
    .flatMap(expandWorkspacePattern)
    .filter((dir) => existsSync(join(dir, 'package.json')))
    .map((dir): WorkspacePackage => {
      const manifestPath = join(dir, 'package.json');
      const manifest = readManifest(manifestPath, 'read workspace manifest');
      if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
        throw scriptError(
          'WorkspaceInvalid',
          'read workspace manifest',
          { path: relative(repoRoot, manifestPath) },
          '"name" and "version" are required',
        );
      }
      return {
        name: manifest.name,
        version: manifest.version,
        isPrivate: manifest.private === true,
        dir,
        relativeDir: relative(repoRoot, dir),
        manifest,
      };
    });
};

const internalDependencies = (
  pkg: WorkspacePackage,
  names: ReadonlySet<string>,
): readonly string[] =>
  DEPENDENCY_FIELDS.flatMap((field) => Object.keys(pkg.manifest[field] ?? {})).filter(
    (name) => name !== pkg.name && names.has(name),
  );

/** Orders packages so that every package comes after the workspace packages it depends on. */
export const sortByDependencies = (
  packages: readonly WorkspacePackage[],
): readonly WorkspacePackage[] => {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const names = new Set(byName.keys());
  const pending = new Map(
    packages.map((pkg) => [pkg.name, new Set(internalDependencies(pkg, names))]),
  );
  const ordered: WorkspacePackage[] = [];
  while (pending.size > 0) {
    const ready = [...pending.entries()]
      .filter(([, deps]) => deps.size === 0)
      .map(([name]) => name)
      .sort();
    if (ready.length === 0) {
      throw scriptError(
        'WorkspaceInvalid',
        'order packages by dependencies',
        { packages: [...pending.keys()] },
        'dependency cycle between workspace packages',
      );
    }
    for (const name of ready) {
      pending.delete(name);
      for (const deps of pending.values()) {
        deps.delete(name);
      }
      const pkg = byName.get(name);
      if (pkg !== undefined) {
        ordered.push(pkg);
      }
    }
  }
  return ordered;
};

/** Public packages in publish order (dependencies first). */
export const publicPackages = (): readonly WorkspacePackage[] =>
  sortByDependencies(listWorkspacePackages().filter((pkg) => !pkg.isPrivate));

/** Finds packages by name or by directory (relative to the repository root or absolute). */
export const selectPackages = (
  packages: readonly WorkspacePackage[],
  selectors: readonly string[],
): readonly WorkspacePackage[] => {
  if (selectors.length === 0) {
    return packages;
  }
  return selectors.map((selector) => {
    const dirs = new Set([resolve(selector), resolve(repoRoot, selector)]);
    const match = packages.find((pkg) => pkg.name === selector || dirs.has(pkg.dir));
    if (match === undefined) {
      throw scriptError(
        'UsageError',
        'select packages',
        { selector, known: packages.map((pkg) => pkg.name) },
        'no public workspace package has this name or directory',
      );
    }
    return match;
  });
};
