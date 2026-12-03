/**
 * Tarball rules, derived from the package itself rather than from a per-package table:
 *
 * - what may ship comes from the `files` field of the packed manifest (plus the files npm always
 *   includes and the targets of `main`, `module`, `types`, `bin` and `exports`);
 * - what must exist comes from those same fields: every target has to be in the tarball;
 * - the `kind` of the `r5n` block adds rules (a `headless` or `react` package ships no sources and
 *   no source maps, a `react-native` package may ship `src` and its maps, peers follow the kind);
 * - `r5n.tarball.allow` waives the file rules for matching files, with a reason, and an exception
 *   that matches nothing is itself a finding. Credentials are never waived.
 */
import { existsSync, statSync } from 'node:fs';
import { isAbsolute, posix, resolve } from 'node:path';
import { scriptError } from './errors.ts';
import { run } from './exec.ts';
import { type PackageKind, peerProblems, type TarballException } from './r5n.ts';
import {
  DEPENDENCY_FIELDS,
  type DependencyMap,
  githubRepository,
  listWorkspacePackages,
  type PackageManifest,
  type PublicPackage,
  parseGithubRepository,
  repositoryUrl,
  type WorkspacePackage,
} from './workspace.ts';

export type FindingRule =
  | 'layout'
  | 'forbidden file'
  | 'kind rule'
  | 'source map'
  | 'not allow-listed'
  | 'missing file'
  | 'files entry'
  | 'exception'
  | 'manifest'
  | 'dependency range'
  | 'peer dependency'
  | 'repository'
  | 'entry point';

export interface Finding {
  readonly rule: FindingRule;
  readonly detail: string;
}

export interface TarballReport {
  readonly tarball: string;
  readonly bytes: number;
  readonly files: readonly string[];
  readonly manifest: PackageManifest;
  readonly findings: readonly Finding[];
}

/** Facts about the workspace that the rules compare a packed manifest with. */
export interface TarballContext {
  /** Versions of the workspace packages, to check packed workspace ranges. */
  readonly workspaceVersions: ReadonlyMap<string, string>;
  /** Names of the private workspace packages: they are never on npm, so nothing may install them. */
  readonly privateNames: ReadonlySet<string>;
  /** `owner/name` the release runs from; `undefined` skips the repository comparison. */
  readonly repository: string | undefined;
}

/** The context of this repository: its workspace versions and the GitHub repository. */
export const workspaceTarballContext = (): TarballContext => {
  const packages = listWorkspacePackages();
  return {
    workspaceVersions: new Map(packages.map((pkg) => [pkg.name, pkg.version])),
    privateNames: new Set(packages.filter((pkg) => pkg.isPrivate).map((pkg) => pkg.name)),
    repository: githubRepository(),
  };
};

/** The content of a tarball, as read from it. */
export interface PackedPackage {
  /** Every file entry, as listed by `tar` (`package/...`). */
  readonly entries: readonly string[];
  readonly manifest: PackageManifest;
  /** Nested `package.json` files by path inside the package, for example `dom/package.json`. */
  readonly nested: ReadonlyMap<string, PackageManifest>;
}

/** Files npm always includes, or that the registry shows. */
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

/** Credentials: no exception can waive these. */
const SECRETS: readonly ForbiddenRule[] = [
  {
    pattern: /(^|\/)(\.env[^/]*|\.npmrc)$/,
    reason: 'environment or registry credentials file',
  },
  { pattern: /\.(pem|key|p12|pfx)$/, reason: 'key or certificate' },
];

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
      /(^|\/)(\.babelrc|\.npmignore|\.DS_Store|\.size-limit\.json|biome\.jsonc?|lefthook\.yml|bunfig\.toml|bun\.lockb?)$/,
    reason: 'tool or environment file',
  },
  { pattern: /\.(tsbuildinfo|tgz|log)$/, reason: 'build artefact or log' },
];

const SOURCE_MAP = /\.map$/;

/** Whether a package of this kind ships its TypeScript sources (and so may ship source maps). */
const KIND_SHIPS_SOURCES: Readonly<Record<PackageKind, boolean>> = {
  // Bundled into `dist` without source maps (tools/build.ts); a map would point at sources that are
  // not in the tarball.
  headless: false,
  react: false,
  // `src` ships for the source export condition (Metro resolves TypeScript sources), so the maps
  // that tools/build.ts writes next to each module resolve.
  'react-native': true,
};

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const escapeRegExp = (text: string): string => text.replace(/[.+^${}()|[\]\\]/g, '\\$&');

/** `files`-style glob: `*` and `?` stay within a folder, `**` crosses folders. */
const globToRegExp = (glob: string): RegExp => {
  let source = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob.charAt(index);
    if (char === '*' && glob.charAt(index + 1) === '*') {
      const folders = glob.charAt(index + 2) === '/';
      source += folders ? '(?:.*/)?' : '.*';
      index += folders ? 2 : 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += escapeRegExp(char);
    }
  }
  return new RegExp(`^${source}$`);
};

/** `exports` subpath pattern: `*` matches any characters, slashes included (Node's rule). */
const exportPatternToRegExp = (pattern: string): RegExp =>
  new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.+')}$`);

const ancestors = (file: string): readonly string[] => {
  const parts = file.split('/');
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
};

/** A `files` entry or exception path: a file, a folder (with everything in it) or a glob. */
const entryMatcher = (entry: string): ((file: string) => boolean) => {
  const pattern = entry.replace(/^\.\//, '').replace(/\/+$/, '');
  if (!/[*?]/.test(pattern)) {
    return (file) => file === pattern || file.startsWith(`${pattern}/`);
  }
  const regex = globToRegExp(pattern);
  return (file) => ancestors(file).some((part) => regex.test(part));
};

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

const entryTargets = (manifest: PackageManifest, withExports: boolean): readonly Target[] => [
  ...ENTRY_FIELDS.flatMap((field) => collectTargets(manifest[field], field)),
  ...(withExports ? collectTargets(manifest.exports, 'exports') : []),
];

/** Checks the entry fields of one package.json (the root one or a nested stub). */
const checkEntryPoints = (
  manifest: PackageManifest,
  manifestPath: string,
  files: ReadonlySet<string>,
): readonly Finding[] => {
  const base = posix.dirname(manifestPath);
  const root = manifestPath === 'package.json';
  return entryTargets(manifest, root).flatMap(({ label, target }): readonly Finding[] => {
    const resolved = posix.normalize(posix.join(base, target));
    const where = root ? label : `${manifestPath} ${label}`;
    if (resolved.startsWith('..') || posix.isAbsolute(resolved)) {
      return [{ rule: 'entry point', detail: `${where} -> ${target} points outside the package` }];
    }
    const exists = resolved.includes('*')
      ? [...files].some((file) => exportPatternToRegExp(resolved).test(file))
      : files.has(resolved);
    return exists
      ? []
      : [{ rule: 'entry point', detail: `${where} -> ${target} is not in the tarball (built?)` }];
  });
};

interface FilesField {
  readonly included: readonly string[];
  readonly excluded: readonly string[];
}

/** `undefined` when `files` is missing or is not an array of strings. */
const readFilesField = (manifest: PackageManifest): FilesField | undefined => {
  const { files } = manifest;
  if (
    !Array.isArray(files) ||
    files.length === 0 ||
    files.some((item) => typeof item !== 'string')
  ) {
    return undefined;
  }
  const entries = files as readonly string[];
  return {
    included: entries.filter((entry) => !entry.startsWith('!')),
    excluded: entries.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1)),
  };
};

interface FileRules {
  readonly kind: PackageKind;
  readonly shipsSources: boolean;
  readonly included: readonly ((file: string) => boolean)[];
  readonly excluded: readonly ((file: string) => boolean)[];
  readonly entryFiles: ReadonlySet<string>;
  readonly exceptions: readonly {
    readonly exception: TarballException;
    matches(file: string): boolean;
  }[];
}

const checkFile = (file: string, rules: FileRules, hasSources: boolean): readonly Finding[] => {
  const secret = SECRETS.find(({ pattern }) => pattern.test(file));
  if (secret !== undefined) {
    return [{ rule: 'forbidden file', detail: `${file} (${secret.reason})` }];
  }
  if (rules.exceptions.some(({ matches }) => matches(file))) {
    return [];
  }
  const forbidden = FORBIDDEN.find(({ pattern }) => pattern.test(file));
  if (forbidden !== undefined) {
    return [{ rule: 'forbidden file', detail: `${file} (${forbidden.reason})` }];
  }
  if (!rules.shipsSources && file.startsWith('src/')) {
    return [
      {
        rule: 'kind rule',
        detail: `${file}: a ${rules.kind} package ships its build output only, not sources`,
      },
    ];
  }
  if (SOURCE_MAP.test(file) && !(rules.shipsSources && hasSources)) {
    return [
      {
        rule: 'source map',
        detail: `${file}: a source map without the sources it points at (not shipped)`,
      },
    ];
  }
  const listed =
    ROOT_FILES.has(file) ||
    rules.entryFiles.has(file) ||
    (rules.included.some((matches) => matches(file)) &&
      !rules.excluded.some((matches) => matches(file)));
  return listed ? [] : [{ rule: 'not allow-listed', detail: file }];
};

const checkFiles = (
  files: readonly string[],
  manifest: PackageManifest,
  source: PublicPackage,
): readonly Finding[] => {
  const field = readFilesField(manifest);
  const { kind, tarballAllow } = source.r5n;
  const rules: FileRules = {
    kind,
    shipsSources: KIND_SHIPS_SOURCES[kind],
    included: (field?.included ?? []).map(entryMatcher),
    excluded: (field?.excluded ?? []).map(entryMatcher),
    entryFiles: new Set(
      entryTargets(manifest, true).map(({ target }) =>
        posix.normalize(target.replace(/^\.\//, '')),
      ),
    ),
    exceptions: tarballAllow.map((exception) => ({
      exception,
      matches: entryMatcher(exception.path),
    })),
  };
  const fileSet = new Set(files);
  const hasSources = files.some((file) => file.startsWith('src/'));
  const unusedEntries = (field?.included ?? [])
    .filter((entry) => !ROOT_FILES.has(entry.replace(/^\.\//, '')))
    .filter((entry) => !files.some(entryMatcher(entry)))
    .map(
      (entry): Finding => ({
        rule: 'files entry',
        detail: `"files" entry "${entry}" matches nothing in the tarball (built?)`,
      }),
    );
  const staleExceptions = rules.exceptions
    .filter(({ matches }) => !files.some(matches))
    .map(
      ({ exception }): Finding => ({
        rule: 'exception',
        detail: `r5n.tarball.allow "${exception.path}" matches no file: remove it (${exception.reason})`,
      }),
    );
  const missing = REQUIRED_FILES.filter(
    (options) => !options.some((file) => fileSet.has(file)),
  ).map((options): Finding => ({ rule: 'missing file', detail: options.join(' or ') }));
  return [
    ...files.flatMap((file) => checkFile(file, rules, hasSources)),
    ...missing,
    ...unusedEntries,
    ...staleExceptions,
  ];
};

/** A packed range for a workspace dependency must accept the version being released. */
const acceptsVersion = (range: string, version: string): boolean =>
  [version, `^${version}`, `~${version}`, `>=${version}`].includes(range);

const repositoryFinding = (detail: string): Finding => ({ rule: 'repository', detail });

const checkRepository = (
  packed: PackageManifest,
  source: PublicPackage,
  context: TarballContext,
): readonly Finding[] => {
  const url = repositoryUrl(packed);
  const repository = parseGithubRepository(url);
  if (repository === undefined) {
    return [
      repositoryFinding(
        `"repository" must point to github.com/<owner>/<name> (npm provenance compares it), found ${url ?? 'none'}`,
      ),
    ];
  }
  const expectedDirectory = source.relativeDir.replaceAll('\\', '/');
  const directory = typeof packed.repository === 'object' ? packed.repository.directory : undefined;
  const sameRepository =
    context.repository === undefined ||
    repository.toLowerCase() === context.repository.toLowerCase();
  return [
    ...(sameRepository
      ? []
      : [
          repositoryFinding(
            `"repository" is ${repository}, the release runs from ${context.repository}`,
          ),
        ]),
    ...(directory === expectedDirectory
      ? []
      : [
          repositoryFinding(
            `"repository.directory" is ${directory ?? 'missing'}, expected ${expectedDirectory}`,
          ),
        ]),
  ];
};

/** `exports` is a target (string, array), a conditions map for ".", or a map with a "." key. */
const definesRootExport = (value: unknown): boolean => {
  if (typeof value === 'string' || Array.isArray(value)) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.includes('.') || (keys.length > 0 && keys.every((key) => !key.startsWith('.')));
};

const checkManifest = (
  packed: PackageManifest,
  source: PublicPackage,
  context: TarballContext,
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
  const files: readonly Finding[] =
    readFilesField(packed) === undefined
      ? [
          {
            rule: 'manifest',
            detail:
              '"files" must list what ships: it is the allow-list the tarball is checked against',
          },
        ]
      : [];
  const exported: readonly Finding[] = definesRootExport(packed.exports)
    ? []
    : [{ rule: 'manifest', detail: '"exports" must define the "." entry point' }];
  const peers: readonly Finding[] = peerProblems(source.r5n.kind, packed.peerDependencies).map(
    (problem): Finding => ({ rule: 'peer dependency', detail: problem }),
  );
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
        if (field === 'devDependencies') {
          return [];
        }
        if (context.privateNames.has(name)) {
          return [
            {
              rule: 'dependency range',
              detail: `${source.name}: ${field}["${name}"] is a private workspace package that is never published, so ${source.name} could not be installed`,
            },
          ];
        }
        const workspaceVersion = context.workspaceVersions.get(name);
        if (workspaceVersion === undefined) {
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
  return [
    ...identity,
    ...privacy,
    ...files,
    ...exported,
    ...peers,
    ...ranges,
    ...checkRepository(packed, source, context),
  ];
};

/** Applies every rule to a package's content. Pure: the tarball is read by `inspectTarball`. */
export const evaluatePackage = (
  packed: PackedPackage,
  source: PublicPackage,
  context: TarballContext,
): readonly Finding[] => {
  const outside = packed.entries.filter((entry) => !entry.startsWith('package/'));
  const files = packed.entries
    .filter((entry) => entry.startsWith('package/'))
    .map((entry) => entry.slice(8));
  const fileSet = new Set(files);
  return [
    ...outside.map(
      (entry): Finding => ({ rule: 'layout', detail: `${entry} is outside package/` }),
    ),
    ...checkFiles(files, packed.manifest, source),
    ...checkManifest(packed.manifest, source, context),
    ...checkEntryPoints(packed.manifest, 'package.json', fileSet),
    ...[...packed.nested].flatMap(([path, manifest]) => checkEntryPoints(manifest, path, fileSet)),
  ];
};

export const inspectTarball = (
  tarball: string,
  source: PublicPackage,
  context: TarballContext,
): TarballReport => {
  const entries = listEntries(tarball);
  const files = entries
    .filter((entry) => entry.startsWith('package/'))
    .map((entry) => entry.slice(8));
  const manifest = readPackedJson(tarball, 'package.json');
  const nested = new Map(
    files
      .filter((file) => file !== 'package.json' && posix.basename(file) === 'package.json')
      .map((file): [string, PackageManifest] => [file, readPackedJson(tarball, file)]),
  );
  return {
    tarball,
    bytes: statSync(tarball).size,
    files,
    manifest,
    findings: evaluatePackage({ entries, manifest, nested }, source, context),
  };
};

export const formatBytes = (bytes: number): string =>
  bytes < 1000 ? `${bytes} B` : `${(bytes / 1000).toFixed(1)} kB`;
