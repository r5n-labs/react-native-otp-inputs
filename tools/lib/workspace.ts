import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { scriptError } from './errors.ts';
import { type PackageKind, parseR5n, type R5nMetadata } from './r5n.ts';

export const repoRoot: string = resolve(import.meta.dirname, '..', '..');

export type DependencyMap = Readonly<Record<string, string>>;

export interface PackageManifest {
  readonly name?: string;
  readonly version?: string;
  readonly private?: boolean;
  readonly workspaces?: readonly string[];
  /** The default catalog, referenced as `catalog:`; Bun reads it from the root manifest. */
  readonly catalog?: DependencyMap;
  /** Named catalogs, referenced as `catalog:<name>`. */
  readonly catalogs?: Readonly<Record<string, DependencyMap>>;
  readonly scripts?: Readonly<Record<string, string>> | undefined;
  readonly repository?: string | { readonly url?: string; readonly directory?: string };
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
  /** The `r5n` block; required for public packages (see `publicPackages`). */
  readonly r5n: R5nMetadata | undefined;
}

/** A public workspace package: it has an `r5n` block, so the tooling knows what it is. */
export interface PublicPackage extends WorkspacePackage {
  readonly r5n: R5nMetadata;
}

/** Fields whose packages a consumer installs: they must be on npm for the package to be usable. */
export const RUNTIME_DEPENDENCY_FIELDS = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

export const DEPENDENCY_FIELDS = [...RUNTIME_DEPENDENCY_FIELDS, 'devDependencies'] as const;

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

const CATALOG_PREFIX = 'catalog:';

/**
 * The version range a `catalog:` or `catalog:<name>` reference stands for, looked up in the
 * catalogs of the root manifest; any other range is returned unchanged. Scripts that copy ranges
 * out of the workspace need it, because a copy (a compatibility fixture, for one) is not a
 * workspace member and has no catalog of its own.
 */
export const resolveCatalogRange = (root: PackageManifest, name: string, range: string): string => {
  if (!range.startsWith(CATALOG_PREFIX)) {
    return range;
  }
  const catalogName = range.slice(CATALOG_PREFIX.length);
  const resolved = (catalogName === '' ? root.catalog : root.catalogs?.[catalogName])?.[name];
  if (resolved === undefined) {
    throw scriptError(
      'WorkspaceInvalid',
      'resolve catalog range',
      { name, range },
      `the root package.json has no ${catalogName === '' ? '"catalog"' : `"catalogs.${catalogName}"`} entry for it`,
    );
  }
  return resolved;
};

/** `owner/name` of a GitHub repository URL (`git+https://github.com/owner/name.git`), or undefined. */
export const parseGithubRepository = (url: string | undefined): string | undefined =>
  url?.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/)?.[1];

/** The `repository` field of a manifest as a URL, whichever of its two forms is used. */
export const repositoryUrl = (manifest: PackageManifest): string | undefined =>
  typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;

/** `owner/name` from the root `repository` field, the single source of the GitHub repository. */
export const githubRepository = (): string => {
  const url = repositoryUrl(rootManifest());
  const repository = parseGithubRepository(url);
  if (repository === undefined) {
    throw scriptError(
      'WorkspaceInvalid',
      'read GitHub repository',
      { repository: url ?? '' },
      'root package.json "repository" must point to github.com/<owner>/<name>',
    );
  }
  return repository;
};

/**
 * The branch releases come from: `vcs.defaultBranch` of `biome.json`, the one place the repository
 * already names it for its tools (the release workflows list it in their triggers).
 */
export const baseBranch = (): string => {
  const config = readJson(join(repoRoot, 'biome.json'), 'read Biome config');
  const vcs = typeof config === 'object' && config !== null && 'vcs' in config ? config.vcs : null;
  const branch =
    typeof vcs === 'object' && vcs !== null && 'defaultBranch' in vcs
      ? vcs.defaultBranch
      : undefined;
  return typeof branch === 'string' ? branch : 'main';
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
        r5n: manifest.r5n === undefined ? undefined : parseR5n(manifest.name, manifest.r5n),
      };
    });
};

const workspaceDependencies = (
  pkg: WorkspacePackage,
  fields: readonly (typeof DEPENDENCY_FIELDS)[number][],
  names: ReadonlySet<string>,
): ReadonlySet<string> =>
  new Set(
    fields
      .flatMap((field) => Object.keys(pkg.manifest[field] ?? {}))
      .filter((name) => name !== pkg.name && names.has(name)),
  );

/**
 * Orders packages so that every package comes after the workspace packages it depends on.
 *
 * Runtime dependencies (`dependencies`, `peerDependencies`, `optionalDependencies`) are a hard
 * order: a cycle between them is an error. A `devDependencies` edge only orders builds (a package
 * may bundle what it depends on in development, so that is built first) and is dropped when it
 * closes a cycle, which npm allows: the packages of such a cycle are then ordered by name.
 */
export const sortByDependencies = <Package extends WorkspacePackage>(
  packages: readonly Package[],
): readonly Package[] => {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const names = new Set(byName.keys());
  const pending = new Map(
    packages.map((pkg) => {
      const hard = workspaceDependencies(pkg, RUNTIME_DEPENDENCY_FIELDS, names);
      const soft = new Set(
        [...workspaceDependencies(pkg, ['devDependencies'], names)].filter(
          (name) => !hard.has(name),
        ),
      );
      return [pkg.name, { hard: new Set(hard), soft }] as const;
    }),
  );
  const ordered: Package[] = [];
  while (pending.size > 0) {
    const free = [...pending.entries()].filter(([, deps]) => deps.hard.size === 0);
    const ready = free.filter(([, deps]) => deps.soft.size === 0).map(([name]) => name);
    // Only development edges are left between the free packages: take the one with the fewest.
    const [fewest] = [...free].sort(
      ([a, left], [b, right]) => left.soft.size - right.soft.size || (a < b ? -1 : 1),
    );
    const batch = ready.length > 0 ? ready.sort() : fewest === undefined ? [] : [fewest[0]];
    if (batch.length === 0) {
      throw scriptError(
        'WorkspaceInvalid',
        'order packages by dependencies',
        { packages: [...pending.keys()] },
        'dependency cycle between workspace packages',
      );
    }
    for (const name of batch) {
      pending.delete(name);
      for (const deps of pending.values()) {
        deps.hard.delete(name);
        deps.soft.delete(name);
      }
      const pkg = byName.get(name);
      if (pkg !== undefined) {
        ordered.push(pkg);
      }
    }
  }
  return ordered;
};

/** The workspace packages a public package installs although they are private, so never on npm. */
export const privateDependencies = (
  pkg: WorkspacePackage,
  privateNames: ReadonlySet<string>,
): readonly { readonly field: string; readonly dependency: string }[] =>
  RUNTIME_DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(pkg.manifest[field] ?? {})
      .filter((dependency) => privateNames.has(dependency))
      .map((dependency) => ({ field, dependency })),
  );

/**
 * Every public package must declare its `r5n` block and may not install a private workspace
 * package (it would never be on npm).
 */
export const requirePublicMetadata = (
  packages: readonly WorkspacePackage[],
  privateNames: ReadonlySet<string>,
): readonly PublicPackage[] => {
  const missing = packages.filter((pkg) => pkg.r5n === undefined).map((pkg) => pkg.name);
  if (missing.length > 0) {
    throw scriptError(
      'WorkspaceInvalid',
      'read public packages',
      { missing },
      'every public package needs an "r5n" block (product, kind) in its package.json',
    );
  }
  for (const pkg of packages) {
    const [first] = privateDependencies(pkg, privateNames);
    if (first !== undefined) {
      throw scriptError(
        'WorkspaceInvalid',
        'read public packages',
        { package: pkg.name, field: first.field, dependency: first.dependency },
        `${pkg.relativeDir}/package.json lists a private workspace package, which is never published: consumers could not install ${pkg.name}. Make ${first.dependency} public, bundle it, or move it to devDependencies`,
      );
    }
  }
  return packages.filter((pkg): pkg is PublicPackage => pkg.r5n !== undefined);
};

/** The public packages among `packages`, validated, in publish order (dependencies first). */
export const publicPackagesOf = (packages: readonly WorkspacePackage[]): readonly PublicPackage[] =>
  sortByDependencies(
    requirePublicMetadata(
      packages.filter((pkg) => !pkg.isPrivate),
      new Set(packages.filter((pkg) => pkg.isPrivate).map((pkg) => pkg.name)),
    ),
  );

/** Public packages in publish order (dependencies first). */
export const publicPackages = (): readonly PublicPackage[] =>
  publicPackagesOf(listWorkspacePackages());

/** Public packages of one kind. */
export const packagesOfKind = (
  packages: readonly PublicPackage[],
  kind: PackageKind,
): readonly PublicPackage[] => packages.filter((pkg) => pkg.r5n.kind === kind);

/** Finds packages by name or by directory (relative to the repository root or absolute). */
export const selectPackages = <Package extends WorkspacePackage>(
  packages: readonly Package[],
  selectors: readonly string[],
): readonly Package[] => {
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
