/**
 * Shared steps of the compatibility scripts: pick versions from the registry, and run a package's
 * own test suite in an isolated project outside the workspace with some dependencies replaced.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, sep } from 'node:path';
import { scriptError } from './errors.ts';
import { run } from './exec.ts';
import type { RegistryPackage } from './registry.ts';
import { compareVersions, isPrerelease, parseVersion, type Version } from './semver.ts';
import { packPackage } from './tarball.ts';
import {
  type DependencyMap,
  listWorkspacePackages,
  type PackageManifest,
  readManifest,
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

const tryParseVersion = (text: string): Version | undefined => {
  try {
    return parseVersion(text);
  } catch {
    return undefined;
  }
};

/** `>=0.76` -> 0.76.0. Only this form is accepted, so the floor is never guessed. */
export const peerMinimum = (manifest: PackageManifest, peer: string): Version => {
  const range = manifest.peerDependencies?.[peer] ?? '';
  const match = /^>=\s*(\d+)\.(\d+)(?:\.(\d+))?$/.exec(range.trim());
  if (match === null) {
    throw scriptError(
      'UsageError',
      'derive compatibility floor',
      { peer, range },
      'peerDependencies must use ">=X.Y" or ">=X.Y.Z"',
    );
  }
  const [, major = '0', minor = '0', patch = '0'] = match;
  return parseVersion(`${major}.${minor}.${patch}`);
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

/** Packs the workspace packages the package depends on and points the fixture at the tarballs. */
const vendorWorkspaceDependencies = (manifest: PackageManifest, workDir: string): DependencyMap => {
  const workspace = new Map(listWorkspacePackages().map((pkg) => [pkg.name, pkg]));
  const vendor = join(workDir, 'vendor');
  mkdirSync(vendor, { recursive: true });
  return Object.fromEntries(
    Object.entries(manifest.dependencies ?? {}).map(([name, range]) => {
      const pkg = workspace.get(name);
      return pkg === undefined
        ? [name, range]
        : [name, `file:./vendor/${basename(packPackage(pkg, vendor))}`];
    }),
  );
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
  const workDir = options.workDir ?? mkdtempSync(join(tmpdir(), `otp-compat-${target}-`));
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
    const fixture: PackageManifest = {
      ...manifest,
      // Lifecycle scripts such as `prepare` must not run in the fixture.
      scripts: undefined,
      name: `${manifest.name ?? 'package'}-compat-${target}`,
      private: true,
      dependencies: vendorWorkspaceDependencies(manifest, workDir),
      devDependencies: applyOverrides(manifest.devDependencies, options.devDependencies),
    };
    writeFileSync(join(workDir, 'package.json'), `${JSON.stringify(fixture, null, 2)}\n`);
    // Same as the workspace bunfig: a flat node_modules, as the React Native Jest preset expects.
    writeFileSync(join(workDir, 'bunfig.toml'), '[install]\nlinker = "hoisted"\n');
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
