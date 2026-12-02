import { existsSync, statSync } from 'node:fs';
import { isAbsolute, posix, resolve } from 'node:path';
import { scriptError } from './errors.ts';
import { run } from './exec.ts';
import {
  DEPENDENCY_FIELDS,
  type DependencyMap,
  type PackageManifest,
  type WorkspacePackage,
} from './workspace.ts';

/** What a package may ship besides its manifest, README, LICENSE and CHANGELOG. */
export interface TarballPolicy {
  /** Top-level directories whose files may ship. */
  readonly directories: readonly string[];
  /** Individual extra files, relative to the package root. */
  readonly files?: readonly string[];
  /** Whether `.map` files may ship. */
  readonly sourceMaps: boolean;
}

export const TARBALL_POLICIES: Readonly<Record<string, TarballPolicy>> = {
  '@r5n/otp-core': { directories: ['dist'], files: ['dom/package.json'], sourceMaps: false },
  '@r5n/otp-react': { directories: ['dist'], sourceMaps: false },
  // `src` ships for the source export condition (Metro resolves TypeScript sources), so bob's
  // source maps resolve and may ship. Packages without `src` must not ship dangling maps.
  'react-native-otp-inputs': { directories: ['lib', 'src'], sourceMaps: true },
};

const ROOT_FILES: ReadonlySet<string> = new Set([
  'package.json',
  'README.md',
  'LICENSE',
  'LICENSE.md',
  'CHANGELOG.md',
]);

const REQUIRED_FILES: readonly (readonly string[])[] = [
  ['package.json'],
  ['README.md'],
  ['LICENSE', 'LICENSE.md'],
];

interface ForbiddenRule {
  readonly pattern: RegExp;
  readonly reason: string;
}

const FORBIDDEN: readonly ForbiddenRule[] = [
  {
    pattern:
      /(^|\/)(__tests__|__mocks__|__fixtures__|__snapshots__|tests?|coverage|node_modules|\.claude|\.github|\.vscode)\//,
    reason: 'test, tooling or dependency directory',
  },
  { pattern: /\.(test|spec)\.[cm]?[jt]sx?$/, reason: 'test file' },
  { pattern: /\.test-d\.[cm]?tsx?$/, reason: 'type test file' },
  { pattern: /(^|\/)tsconfig[^/]*\.json$/, reason: 'TypeScript project file' },
  {
    pattern: /(^|\/)(jest|vitest|vite|tsdown|babel|metro|eslint|prettier|bob)\.config\.[^/]+$/,
    reason: 'tool configuration',
  },
  {
    pattern:
      /(^|\/)(\.babelrc|\.npmrc|\.npmignore|\.env[^/]*|\.DS_Store|\.size-limit\.json|biome\.json|lefthook\.yml|bunfig\.toml|bun\.lock)$/,
    reason: 'tool or environment file',
  },
  { pattern: /\.(tsbuildinfo|tgz|log)$/, reason: 'build artefact or log' },
];

const SOURCE_MAP: ForbiddenRule = { pattern: /\.map$/, reason: 'source map' };

/** Fields that point at files inside the package. `exports` is handled separately. */
const ENTRY_FIELDS = [
  'main',
  'module',
  'types',
  'typings',
  'react-native',
  'source',
  'browser',
  'unpkg',
  'jsdelivr',
  'bin',
] as const;

const FORBIDDEN_PROTOCOLS = ['workspace:', 'catalog:', 'link:', 'file:', 'portal:', 'patch:'];

export interface Finding {
  readonly rule: string;
  readonly detail: string;
}

export interface TarballReport {
  readonly tarball: string;
  readonly bytes: number;
  readonly files: readonly string[];
  readonly manifest: PackageManifest;
  readonly findings: readonly Finding[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Packs with Bun, which rewrites `workspace:` ranges (npm would not). Returns the tarball path. */
export const packPackage = (pkg: WorkspacePackage, destination: string): string => {
  const { stdout } = run(
    'bun',
    ['pm', 'pack', '--destination', destination, '--ignore-scripts', '--quiet'],
    { cwd: pkg.dir, operation: `pack ${pkg.name}` },
  );
  const printed = stdout.trim().split('\n').at(-1) ?? '';
  const tarball = isAbsolute(printed) ? printed : resolve(destination, printed);
  if (printed === '' || !existsSync(tarball)) {
    throw scriptError(
      'CommandFailed',
      `pack ${pkg.name}`,
      { dir: pkg.relativeDir, printed },
      'bun pm pack did not report a tarball that exists',
    );
  }
  return tarball;
};

const listEntries = (tarball: string): readonly string[] =>
  run('tar', ['-tzf', tarball], { operation: 'list tarball' })
    .stdout.split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.endsWith('/'));

const readPackedJson = (tarball: string, file: string): PackageManifest => {
  const operation = `read ${file} from the tarball`;
  const { stdout } = run('tar', ['-xzOf', tarball, `package/${file}`], { operation });
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch (error) {
    throw scriptError('TarballRejected', operation, { tarball }, 'invalid JSON', error);
  }
  if (!isRecord(value)) {
    throw scriptError('TarballRejected', operation, { tarball }, 'not a JSON object');
  }
  return value as PackageManifest;
};

interface Target {
  readonly label: string;
  readonly target: string;
}

const collectTargets = (value: unknown, label: string): readonly Target[] => {
  if (typeof value === 'string') {
    return [{ label, target: value }];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectTargets(item, `${label}[${index}]`));
  }
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([key, item]) =>
      collectTargets(item, `${label}["${key}"]`),
    );
  }
  // `null` blocks a subpath and `false` excludes a browser module: nothing to resolve.
  return [];
};

const globToRegExp = (glob: string): RegExp =>
  new RegExp(
    `^${glob
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.+')}$`,
  );

/** Checks the entry fields of one package.json (the root one or a nested stub). */
const checkEntryPoints = (
  manifest: PackageManifest,
  manifestPath: string,
  files: ReadonlySet<string>,
): readonly Finding[] => {
  const base = posix.dirname(manifestPath);
  const targets = [
    ...ENTRY_FIELDS.flatMap((field) => collectTargets(manifest[field], field)),
    ...(manifestPath === 'package.json' ? collectTargets(manifest.exports, 'exports') : []),
  ];
  return targets.flatMap(({ label, target }): readonly Finding[] => {
    const resolved = posix.normalize(posix.join(base, target));
    const where = manifestPath === 'package.json' ? label : `${manifestPath} ${label}`;
    if (resolved.startsWith('..') || posix.isAbsolute(resolved)) {
      return [{ rule: 'entry point', detail: `${where} -> ${target} points outside the package` }];
    }
    const exists = resolved.includes('*')
      ? [...files].some((file) => globToRegExp(resolved).test(file))
      : files.has(resolved);
    return exists
      ? []
      : [{ rule: 'entry point', detail: `${where} -> ${target} is not in the tarball (built?)` }];
  });
};

const checkFiles = (files: readonly string[], policy: TarballPolicy): readonly Finding[] => {
  const forbidden = policy.sourceMaps ? FORBIDDEN : [...FORBIDDEN, SOURCE_MAP];
  const extraFiles = new Set(policy.files ?? []);
  const fileSet = new Set(files);
  const allowed = (file: string): boolean =>
    ROOT_FILES.has(file) ||
    extraFiles.has(file) ||
    policy.directories.some((dir) => file.startsWith(`${dir}/`));
  return [
    ...files.flatMap((file): readonly Finding[] => {
      const rule = forbidden.find(({ pattern }) => pattern.test(file));
      if (rule !== undefined) {
        return [{ rule: 'forbidden file', detail: `${file} (${rule.reason})` }];
      }
      return allowed(file) ? [] : [{ rule: 'not allow-listed', detail: file }];
    }),
    ...REQUIRED_FILES.filter((options) => !options.some((file) => fileSet.has(file))).map(
      (options): Finding => ({ rule: 'missing file', detail: options.join(' or ') }),
    ),
  ];
};

/** A packed range for a workspace dependency must accept the version being released. */
const acceptsVersion = (range: string, version: string): boolean =>
  [version, `^${version}`, `~${version}`, `>=${version}`].includes(range);

const checkManifest = (
  packed: PackageManifest,
  source: WorkspacePackage,
  workspaceVersions: ReadonlyMap<string, string>,
): readonly Finding[] => {
  const identity: readonly Finding[] =
    packed.name === source.name && packed.version === source.version
      ? []
      : [
          {
            rule: 'manifest',
            detail: `packed ${String(packed.name)}@${String(packed.version)} differs from ${source.name}@${source.version}`,
          },
        ];
  const privacy: readonly Finding[] =
    packed.private === true ? [{ rule: 'manifest', detail: '"private": true' }] : [];
  const ranges = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries((packed[field] ?? {}) as DependencyMap).flatMap(
      ([name, range]): readonly Finding[] => {
        const protocol = FORBIDDEN_PROTOCOLS.find((prefix) => range.startsWith(prefix));
        if (protocol !== undefined) {
          return [
            {
              rule: 'dependency range',
              detail: `${field}["${name}"] = "${range}": the ${protocol} protocol is not installable from npm`,
            },
          ];
        }
        const workspaceVersion = workspaceVersions.get(name);
        if (field === 'devDependencies' || workspaceVersion === undefined) {
          return [];
        }
        return acceptsVersion(range, workspaceVersion)
          ? []
          : [
              {
                rule: 'dependency range',
                detail: `${field}["${name}"] = "${range}" does not target the workspace version ${workspaceVersion}`,
              },
            ];
      },
    ),
  );
  return [...identity, ...privacy, ...ranges];
};

export const inspectTarball = (
  tarball: string,
  source: WorkspacePackage,
  workspaceVersions: ReadonlyMap<string, string>,
): TarballReport => {
  const policy = TARBALL_POLICIES[source.name];
  if (policy === undefined) {
    throw scriptError(
      'UsageError',
      'inspect tarball',
      { package: source.name },
      'no allow-list in scripts/lib/tarball.ts TARBALL_POLICIES',
    );
  }
  const entries = listEntries(tarball);
  const outside = entries.filter((entry) => !entry.startsWith('package/'));
  const files = entries
    .filter((entry) => entry.startsWith('package/'))
    .map((entry) => entry.slice(8));
  const fileSet = new Set(files);
  const manifest = readPackedJson(tarball, 'package.json');
  const nested = files
    .filter((file) => file !== 'package.json' && posix.basename(file) === 'package.json')
    .flatMap((file) => checkEntryPoints(readPackedJson(tarball, file), file, fileSet));
  const findings: readonly Finding[] = [
    ...outside.map(
      (entry): Finding => ({ rule: 'layout', detail: `${entry} is outside package/` }),
    ),
    ...checkFiles(files, policy),
    ...checkManifest(manifest, source, workspaceVersions),
    ...checkEntryPoints(manifest, 'package.json', fileSet),
    ...nested,
  ];
  return { tarball, bytes: statSync(tarball).size, files, manifest, findings };
};

export const formatBytes = (bytes: number): string =>
  bytes < 1000 ? `${bytes} B` : `${(bytes / 1000).toFixed(1)} kB`;
