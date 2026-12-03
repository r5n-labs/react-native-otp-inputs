/**
 * Shared steps of the compatibility scripts: pick the package to test, pick versions from the
 * registry, and run the package's own test suite in an isolated project outside the workspace
 * with some dependencies replaced.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { scriptError } from './errors.ts';
import { run } from './exec.ts';
import type { PackageKind } from './r5n.ts';
import type { RegistryPackage } from './registry.ts';
import { compareVersions, isPrerelease, parseVersion, type Version } from './semver.ts';
import { packPackage } from './tarball.ts';
import {
  DEPENDENCY_FIELDS,
  type DependencyMap,
  listWorkspacePackages,
  type PackageManifest,
  type PublicPackage,
  packagesOfKind,
  RUNTIME_DEPENDENCY_FIELDS,
  readManifest,
  resolveCatalogRange,
  rootManifest,
  sortByDependencies,
  type WorkspacePackage,
} from './workspace.ts';

export type CompatTarget = 'floor' | 'latest';

/** Package name -> version; `null` removes the entry. */
export type DependencyOverrides = Readonly<Record<string, string | null>>;

const SKIPPED_DIRECTORIES = new Set(['node_modules', 'lib', 'dist', 'coverage']);

export const parseTarget = (value: string | undefined, usage: string): CompatTarget => {
  switch (value) {
    case 'floor':
    case 'latest':
      return value;
    default:
      throw scriptError('UsageError', 'parse arguments', { target: value ?? '' }, usage);
  }
};

/**
 * The package a compatibility run tests: the public workspace package in `--package-dir` (it must
 * have the script's kind), or the only package of that kind.
 */
export const compatPackage = (
  packages: readonly PublicPackage[],
  kind: PackageKind,
  packageDir: string | undefined,
  usage: string,
): PublicPackage => {
  const candidates = packagesOfKind(packages, kind);
  if (packageDir === undefined) {
    const [only] = candidates;
    if (only !== undefined && candidates.length === 1) {
      return only;
    }
    throw scriptError(
      'UsageError',
      'select package',
      { kind, candidates: candidates.map((pkg) => pkg.relativeDir) },
      candidates.length === 0
        ? `no public workspace package has kind "${kind}"`
        : `several packages have kind "${kind}": pass --package-dir\n${usage}`,
    );
  }
  const dir = resolve(packageDir);
  const match = packages.find((pkg) => pkg.dir === dir);
  if (match?.r5n.kind !== kind) {
    throw scriptError(
      'UsageError',
      'select package',
      { packageDir, kind, candidates: candidates.map((pkg) => pkg.relativeDir) },
      match === undefined
        ? 'not the directory of a public workspace package'
        : `the package has kind "${match.r5n.kind}", this script tests "${kind}" packages`,
    );
  }
  return match;
};

const tryParseVersion = (text: string): Version | undefined => {
  try {
    return parseVersion(text);
  } catch {
    return undefined;
  }
};

/** `19.2` -> 19.2.0; `x` and `*` have no number. */
const bound = (part: string | undefined): number | undefined =>
  part === undefined ? 0 : /^\d+$/.test(part) ? Number(part) : undefined;

const LOWER_BOUND = /^(?:>=|\^|~|=)?v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/;

/**
 * The lowest version one `||` alternative accepts: its greatest lower bound. `undefined` when it has
 * none (`<20`, `*`) or uses a form that cannot be read as one (`>19.0.0`, a prerelease, a hyphen
 * range), so the floor is never guessed.
 */
const alternativeFloor = (alternative: string): Version | undefined => {
  const comparators = alternative
    .trim()
    .replace(/(>=|<=|>|<|\^|~|=)\s+/g, '$1')
    .split(/\s+/)
    .filter((comparator) => comparator !== '');
  let floor: Version | undefined;
  for (const comparator of comparators) {
    if (comparator.startsWith('<')) {
      continue;
    }
    const match = LOWER_BOUND.exec(comparator);
    if (match === null) {
      return undefined;
    }
    const major = bound(match[1]);
    const minor = bound(match[2]);
    const patch = bound(match[3]);
    if (major === undefined) {
      continue;
    }
    const candidate: Version = { major, minor: minor ?? 0, patch: patch ?? 0, prerelease: [] };
    floor = floor === undefined || compareVersions(candidate, floor) > 0 ? candidate : floor;
  }
  return floor;
};

/**
 * The lowest version a peer range accepts: the lowest lower bound of its `||` alternatives.
 * Accepts `>=X.Y[.Z]`, `^X.Y[.Z]`, `~X.Y[.Z]`, `X.Y.Z` and `X.Y.x`, with upper bounds (`<21`) and
 * alternatives (`^19.0 || ^20`). `undefined` when any alternative has no readable lower bound.
 */
export const rangeFloor = (range: string): Version | undefined => {
  const floors = range.split('||').map(alternativeFloor);
  const known = floors.filter((floor): floor is Version => floor !== undefined);
  if (known.length !== floors.length) {
    return undefined;
  }
  return known.reduce((lowest, floor) => (compareVersions(floor, lowest) < 0 ? floor : lowest));
};

/** The floor of the `peer` range of a package; fails naming the package, the field and the file. */
export const peerMinimum = (
  pkg: Pick<WorkspacePackage, 'name' | 'manifest' | 'relativeDir'>,
  peer: string,
): Version => {
  const range = pkg.manifest.peerDependencies?.[peer];
  const floor = range === undefined ? undefined : rangeFloor(range);
  if (floor !== undefined) {
    return floor;
  }
  throw scriptError(
    'WorkspaceInvalid',
    'derive compatibility floor',
    { package: pkg.name, field: `peerDependencies["${peer}"]`, range: range ?? '' },
    `the compatibility floor is the lowest version the range accepts, so it needs a lower bound: edit peerDependencies in ${pkg.relativeDir}/package.json to use ">=X.Y[.Z]", "^X.Y[.Z]" or "~X.Y[.Z]", optionally with an upper bound ("<21") or alternatives ("^19.0 || ^20")`,
  );
};

export const newestStable = (
  name: string,
  registry: RegistryPackage,
  accept: (version: Version) => boolean,
): string => {
  const candidates = [...registry.versions.keys()]
    .map((text) => ({ text, version: tryParseVersion(text) }))
    .filter(
      (entry): entry is { text: string; version: Version } =>
        entry.version !== undefined && !isPrerelease(entry.version) && accept(entry.version),
    )
    .sort((a, b) => compareVersions(b.version, a.version));
  const [newest] = candidates;
  if (newest === undefined) {
    throw scriptError('RegistryUnavailable', 'pick version', { name }, 'no stable version matches');
  }
  return newest.text;
};

/** Newest stable release of the same major and minor as `minimum`, at or above it. */
export const newestPatchOf = (name: string, registry: RegistryPackage, minimum: Version): string =>
  newestStable(
    name,
    registry,
    (version) =>
      version.major === minimum.major &&
      version.minor === minimum.minor &&
      compareVersions(version, minimum) >= 0,
  );

/** Newest stable release with the same major and minor as `version` (for `@types/*` packages). */
export const newestOfMinor = (name: string, registry: RegistryPackage, version: string): string =>
  newestPatchOf(name, registry, { ...parseVersion(version), patch: 0, prerelease: [] });

/** `^19.3.0` -> `19.3.0`. */
export const lowerBound = (range: string | undefined, context: string): string => {
  const text = range?.trim().replace(/^[\^~=]/, '') ?? '';
  if (tryParseVersion(text) === undefined) {
    throw scriptError(
      'RegistryUnavailable',
      'read peer range',
      { context, range },
      'unexpected range',
    );
  }
  return text;
};

export const applyOverrides = (
  base: DependencyMap | undefined,
  overrides: DependencyOverrides,
): DependencyMap => {
  const merged: Record<string, string> = { ...base };
  for (const [name, version] of Object.entries(overrides)) {
    if (version === null) {
      delete merged[name];
    } else {
      merged[name] = version;
    }
  }
  return merged;
};

/** Builds a workspace dependency, so the packed tarball holds its current build output. */
const buildWorkspacePackage = (pkg: WorkspacePackage): void => {
  if (pkg.manifest.scripts?.build === undefined) {
    return;
  }
  run('bun', ['run', 'build'], {
    cwd: pkg.dir,
    operation: `build ${pkg.name}`,
    inherit: true,
  });
};

/**
 * The workspace packages a fixture must install from tarballs, in dependency order: every workspace
 * package that `manifest` references in any dependency field (a development dependency such as a
 * shared test helper, a peer, an optional dependency), and what those packages install in turn
 * (their `dependencies`, `peerDependencies` and `optionalDependencies`; their development
 * dependencies are not installed with them). Fails early when a `workspace:` reference names a
 * package that is not in the workspace, because the fixture could not install it either.
 */
export const planVendoring = (
  manifest: PackageManifest,
  workspace: ReadonlyMap<string, WorkspacePackage>,
): readonly WorkspacePackage[] => {
  const root = manifest.name;
  const needed = new Map<string, WorkspacePackage>();
  const visit = (
    owner: string,
    owned: PackageManifest,
    fields: readonly (typeof DEPENDENCY_FIELDS)[number][],
  ): void => {
    for (const field of fields) {
      for (const [name, range] of Object.entries(owned[field] ?? {})) {
        const pkg = workspace.get(name);
        if (pkg === undefined && range.startsWith('workspace:')) {
          throw scriptError(
            'WorkspaceInvalid',
            'vendor workspace dependencies',
            { package: owner, field, dependency: name },
            `"${range}" names a package that is not in the workspace, so the compatibility fixture cannot install it`,
          );
        }
        if (pkg !== undefined && name !== root && !needed.has(name)) {
          needed.set(name, pkg);
          visit(name, pkg.manifest, RUNTIME_DEPENDENCY_FIELDS);
        }
      }
    }
  };
  visit(root ?? '', manifest, DEPENDENCY_FIELDS);
  return sortByDependencies([...needed.values()]);
};

interface FixtureDependencies {
  readonly dependencies: DependencyMap;
  readonly devDependencies: DependencyMap | undefined;
  readonly optionalDependencies: DependencyMap | undefined;
  readonly peerDependencies: DependencyMap | undefined;
}

/**
 * The dependency fields of the fixture's `package.json`: every vendored workspace package points at
 * its tarball. A workspace peer cannot stay a peer (the fixture is the project that installs it), so
 * it is installed from its tarball as a dependency, unless another field installs it already.
 */
export const fixtureDependencies = (
  manifest: PackageManifest,
  tarballs: ReadonlyMap<string, string>,
  root: PackageManifest,
): FixtureDependencies => {
  const rewrite = (map: DependencyMap | undefined): DependencyMap | undefined =>
    map === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(map).map(([name, range]) => [
            name,
            tarballs.get(name) ?? resolveCatalogRange(root, name, range),
          ]),
        );
  const dependencies = rewrite(manifest.dependencies) ?? {};
  const devDependencies = rewrite(manifest.devDependencies);
  const optionalDependencies = rewrite(manifest.optionalDependencies);
  const peers = Object.entries(manifest.peerDependencies ?? {});
  const installed = new Set([
    ...Object.keys(dependencies),
    ...Object.keys(devDependencies ?? {}),
    ...Object.keys(optionalDependencies ?? {}),
  ]);
  const movedPeers = peers.filter(([name]) => tarballs.has(name) && !installed.has(name));
  return {
    dependencies: {
      ...dependencies,
      ...Object.fromEntries(movedPeers.map(([name]) => [name, tarballs.get(name) ?? ''])),
    },
    devDependencies,
    optionalDependencies,
    peerDependencies:
      manifest.peerDependencies === undefined
        ? undefined
        : Object.fromEntries(
            peers
              .filter(([name]) => !tarballs.has(name))
              .map(([name, range]) => [name, resolveCatalogRange(root, name, range)]),
          ),
  };
};

/**
 * Builds and packs the workspace packages the package references (directly or through one another)
 * and returns their tarballs by name, because none of them is on npm at this version yet.
 */
const vendorWorkspaceDependencies = (
  manifest: PackageManifest,
  workDir: string,
): ReadonlyMap<string, string> => {
  const workspace = new Map(listWorkspacePackages().map((pkg) => [pkg.name, pkg]));
  const vendor = join(workDir, 'vendor');
  mkdirSync(vendor, { recursive: true });
  // Dependencies first: a package's build may need the build output of what it depends on.
  return new Map(
    planVendoring(manifest, workspace).map((pkg) => {
      buildWorkspacePackage(pkg);
      return [pkg.name, `file:./vendor/${basename(packPackage(pkg, vendor))}`];
    }),
  );
};

/**
 * The `bunfig.toml` of the fixture: the package's own (its `[test]` preload and coverage settings,
 * which the copied tests need) followed by the install table the workspace uses. A package that
 * sets `[install]` itself would be overridden silently, so it fails instead.
 */
export const fixtureBunfig = (packageBunfig: string, packageDir: string): string => {
  if (/^\s*\[+\s*install\b/m.test(packageBunfig)) {
    throw scriptError(
      'WorkspaceInvalid',
      'write fixture bunfig',
      { packageDir },
      'the package bunfig.toml defines [install], which the compatibility fixture sets itself (hoisted linker): keep the package bunfig.toml to [test]',
    );
  }
  const own = packageBunfig.trimEnd();
  return `${own === '' ? '' : `${own}\n\n`}[install]\nlinker = "hoisted"\n`;
};

export const installedVersion = (workDir: string, name: string): string | undefined => {
  const path = join(workDir, 'node_modules', name, 'package.json');
  return existsSync(path) ? readManifest(path, `read installed ${name}`).version : undefined;
};

export interface FixtureOptions {
  readonly target: CompatTarget;
  readonly packageDir: string;
  readonly manifest: PackageManifest;
  readonly devDependencies: DependencyOverrides;
  /** `undefined` creates a temporary directory, removed afterwards unless `keep` is set. */
  readonly workDir: string | undefined;
  readonly keep: boolean;
  /** Extra files written into the fixture before installing, by relative path. */
  readonly files?: Readonly<Record<string, string>>;
  /** Packages whose installed versions are printed. */
  readonly report: readonly string[];
  /** Installed versions that must match exactly, or the run fails before testing. */
  readonly expect: Readonly<Record<string, string>>;
}

/**
 * Copies the package without its build output, replaces dev dependencies, installs workspace
 * dependencies from packed tarballs, checks the installed versions and calls `test` in the fixture.
 */
export const withFixture = (options: FixtureOptions, test: (workDir: string) => void): void => {
  const { target, packageDir, manifest } = options;
  const workDir = options.workDir ?? mkdtempSync(join(tmpdir(), `r5n-compat-${target}-`));
  if (existsSync(workDir) && readdirSync(workDir).length > 0) {
    throw scriptError(
      'UsageError',
      'prepare fixture',
      { workDir },
      'the work directory must be empty',
    );
  }
  try {
    cpSync(packageDir, workDir, {
      recursive: true,
      // Top-level build output only: `src/lib/` and the like are sources.
      filter: (source) => {
        const path = relative(packageDir, source);
        return !SKIPPED_DIRECTORIES.has(path) && !path.split(sep).includes('node_modules');
      },
    });
    const tarballs = vendorWorkspaceDependencies(manifest, workDir);
    const vendored = fixtureDependencies(manifest, tarballs, rootManifest());
    const fixture: PackageManifest = {
      ...manifest,
      // Lifecycle scripts such as `prepare` must not run in the fixture.
      scripts: undefined,
      name: `${manifest.name ?? 'package'}-compat-${target}`,
      private: true,
      dependencies: vendored.dependencies,
      devDependencies: applyOverrides(vendored.devDependencies, options.devDependencies),
      ...(vendored.optionalDependencies === undefined
        ? {}
        : { optionalDependencies: vendored.optionalDependencies }),
      ...(vendored.peerDependencies === undefined
        ? {}
        : { peerDependencies: vendored.peerDependencies }),
      // Every vendored package, so a vendored package's own workspace dependencies resolve too.
      ...(tarballs.size === 0 ? {} : { overrides: Object.fromEntries(tarballs) }),
    };
    writeFileSync(join(workDir, 'package.json'), `${JSON.stringify(fixture, null, 2)}\n`);
    // The package's own `[test]` configuration (preload, coverage) plus the workspace's install
    // setting: a flat node_modules, as the React Native tooling expects.
    const packageBunfig = join(packageDir, 'bunfig.toml');
    writeFileSync(
      join(workDir, 'bunfig.toml'),
      fixtureBunfig(
        existsSync(packageBunfig) ? readFileSync(packageBunfig, 'utf8') : '',
        packageDir,
      ),
    );
    for (const [path, content] of Object.entries(options.files ?? {})) {
      writeFileSync(join(workDir, path), content);
    }
    run('bun', ['install'], {
      cwd: workDir,
      operation: `install ${target} fixture`,
      inherit: true,
    });

    for (const name of options.report) {
      const version = installedVersion(workDir, name);
      if (version !== undefined) {
        console.log(`  ${name.padEnd(32)} ${version}`);
      }
    }
    const mismatched = Object.entries(options.expect).filter(
      ([name, expected]) => installedVersion(workDir, name) !== expected,
    );
    if (mismatched.length > 0) {
      throw scriptError(
        'CommandFailed',
        'verify fixture',
        { mismatched },
        'installed versions differ from the target',
      );
    }
    test(workDir);
  } finally {
    if (options.keep || options.workDir !== undefined) {
      console.log(`Fixture kept in ${workDir}`);
    } else {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
};
