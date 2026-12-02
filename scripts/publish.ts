/**
 * Publishes the workspace packages whose current version is not on npm yet, in dependency order,
 * then creates a `<name>@<version>` git tag and GitHub release for each.
 *
 * Why not `changeset publish`: Changesets 3.1 does not detect Bun and falls back to `npm pack`,
 * which leaves `workspace:^` ranges in the published manifest. Tarballs are packed with
 * `bun pm pack` (rewrites them) and published with `npm publish <tarball>` (keeps provenance and
 * npm trusted publishing). See `.github/RELEASING.md`.
 *
 *   bun scripts/publish.ts plan                     what a release would do (read-only)
 *   bun scripts/publish.ts pack [--out-dir <dir>]   pack + check tarballs, write release-plan.json
 *   bun scripts/publish.ts publish --from <dir>     dry run: `npm publish --dry-run`, print gh commands
 *   bun scripts/publish.ts publish --from <dir> --execute
 *                                                   real publish; refused outside GitHub Actions on
 *                                                   the release branch of the upstream repository
 *
 * Every step is idempotent: versions already on npm and releases that already exist are skipped.
 * A failed package does not stop the others: packages that do not depend on it are still published,
 * and the command fails at the end, listing every failure.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { extractChangelogEntry } from './lib/changelog.ts';
import { reportError, runMain, scriptError } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { fetchRegistryPackage, type RegistryPackage } from './lib/registry.ts';
import { compareVersions, isPrerelease, parseVersion } from './lib/semver.ts';
import { formatBytes, inspectTarball, packPackage } from './lib/tarball.ts';
import {
  githubRepository,
  listWorkspacePackages,
  publicPackages,
  readJson,
  repoRoot,
  type WorkspacePackage,
} from './lib/workspace.ts';

/** Gets GitHub's "Latest release" badge; the other packages' releases never take it. */
const FLAGSHIP = 'react-native-otp-inputs';
const PLAN_FILE = 'release-plan.json';
const PLAN_SCHEMA = 2;
/** Fields whose workspace packages must be on npm before a dependant is published. */
const RUNTIME_DEPENDENCY_FIELDS = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;
/** npm trusted publishing (OIDC) needs npm CLI 11.5.1 or newer. */
const MIN_NPM = parseVersion('11.5.1');

type ReleaseStatus = 'exists' | 'missing' | 'unknown';

interface ReleaseEntry {
  readonly name: string;
  readonly version: string;
  readonly gitTag: string;
  readonly distTag: string;
  readonly prerelease: boolean;
  readonly githubLatest: boolean;
  readonly onNpm: boolean;
  readonly githubRelease: ReleaseStatus;
  /** Tarball file name inside the plan directory; `null` when the version is already on npm. */
  readonly tarball: string | null;
  /** Public workspace packages this one installs; it is not published when one of them fails. */
  readonly dependsOn: readonly string[];
  readonly notes: string;
}

/** An entry before its release notes are read (only entries that need work get notes). */
type PlannedEntry = Omit<ReleaseEntry, 'notes'>;

interface ReleasePlan {
  readonly schema: typeof PLAN_SCHEMA;
  readonly repository: string;
  readonly baseBranch: string;
  readonly commit: string;
  readonly entries: readonly ReleaseEntry[];
}

const USAGE = `Usage:
  bun scripts/publish.ts plan
  bun scripts/publish.ts pack [--out-dir <dir>]
  bun scripts/publish.ts publish --from <dir> [--execute]`;

const baseBranch = (): string => {
  const config = readJson(join(repoRoot, '.changeset', 'config.json'), 'read Changesets config');
  const branch =
    typeof config === 'object' && config !== null && 'baseBranch' in config
      ? config.baseBranch
      : undefined;
  // Changesets' own default when `baseBranch` is not set.
  return typeof branch === 'string' ? branch : 'main';
};

const currentCommit = (): string =>
  process.env.GITHUB_SHA ??
  run('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    operation: 'read current commit',
  }).stdout.trim();

/** Prereleases go to their identifier's tag (`8.1.0-beta.0` -> `beta`); old lines never take `latest`. */
const distTagFor = (version: string, registry: RegistryPackage): string => {
  const parsed = parseVersion(version);
  if (isPrerelease(parsed)) {
    const [identifier = 'next'] = parsed.prerelease;
    return /^[a-z][a-z0-9-]*$/i.test(identifier) ? identifier.toLowerCase() : 'next';
  }
  const latest = registry.distTags.latest;
  return latest !== undefined && compareVersions(parsed, parseVersion(latest)) < 0
    ? `latest-${parsed.major}`
    : 'latest';
};

const githubReleaseStatus = (repository: string, tag: string): ReleaseStatus => {
  const result = run('gh', ['release', 'view', tag, '--repo', repository, '--json', 'tagName'], {
    operation: `look up GitHub release ${tag}`,
    allowFailure: true,
  });
  if (result.exitCode === 0) {
    return 'exists';
  }
  return /release not found/i.test(result.stderr) ? 'missing' : 'unknown';
};

const releaseNotes = (pkg: WorkspacePackage, repository: string): string => {
  const changelog = join(pkg.dir, 'CHANGELOG.md');
  const entry = existsSync(changelog)
    ? extractChangelogEntry(readFileSync(changelog, 'utf8'), pkg.version)
    : undefined;
  if (entry !== undefined) {
    return entry;
  }
  console.warn(`warning: no CHANGELOG.md entry for ${pkg.name}@${pkg.version}; using a link`);
  return `See [${pkg.relativeDir}/CHANGELOG.md](https://github.com/${repository}/blob/${baseBranch()}/${pkg.relativeDir}/CHANGELOG.md).`;
};

interface PlannedPackage {
  readonly pkg: WorkspacePackage;
  readonly entry: PlannedEntry;
}

const planPackages = async (repository: string): Promise<readonly PlannedPackage[]> => {
  const planned: PlannedPackage[] = [];
  const packages = publicPackages();
  const names = new Set(packages.map((pkg) => pkg.name));
  for (const pkg of packages) {
    const registry = await fetchRegistryPackage(pkg.name);
    const gitTag = `${pkg.name}@${pkg.version}`;
    const distTag = distTagFor(pkg.version, registry);
    planned.push({
      pkg,
      entry: {
        name: pkg.name,
        version: pkg.version,
        gitTag,
        distTag,
        prerelease: isPrerelease(parseVersion(pkg.version)),
        githubLatest: pkg.name === FLAGSHIP && distTag === 'latest',
        onNpm: registry.versions.has(pkg.version),
        githubRelease: githubReleaseStatus(repository, gitTag),
        tarball: null,
        dependsOn: [
          ...new Set(
            RUNTIME_DEPENDENCY_FIELDS.flatMap((field) => Object.keys(pkg.manifest[field] ?? {})),
          ),
        ].filter((name) => names.has(name)),
      },
    });
  }
  return planned;
};

const needsWork = (entry: PlannedEntry): boolean =>
  !entry.onNpm || entry.githubRelease !== 'exists';

const printPlan = (entries: readonly PlannedEntry[]): void => {
  const rows = entries.map((entry) => [
    `${entry.name}@${entry.version}`,
    entry.onNpm ? 'on npm' : 'to publish',
    `release ${entry.githubRelease}`,
    `dist-tag ${entry.distTag}`,
    entry.githubLatest ? 'latest release' : '',
  ]);
  const widths =
    rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? [];
  for (const row of rows) {
    console.log(
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    );
  }
};

const commandPlan = async (): Promise<void> => {
  const repository = githubRepository();
  const planned = await planPackages(repository);
  printPlan(planned.map(({ entry }) => entry));
  const pending = planned.filter(({ entry }) => needsWork(entry)).length;
  console.log(
    pending === 0 ? 'Nothing to release.' : `${pending} package(s) need publishing or a release.`,
  );
};

const commandPack = async (outDir: string | undefined): Promise<void> => {
  const repository = githubRepository();
  const directory =
    outDir === undefined ? mkdtempSync(join(tmpdir(), 'otp-release-')) : resolve(outDir);
  if (existsSync(directory) && readdirSync(directory).length > 0) {
    throw scriptError(
      'UsageError',
      'pack release',
      { outDir: directory },
      'the output directory must be empty',
    );
  }
  mkdirSync(directory, { recursive: true });
  const versions = new Map(listWorkspacePackages().map((pkg) => [pkg.name, pkg.version]));
  const entries: ReleaseEntry[] = [];
  for (const { pkg, entry } of await planPackages(repository)) {
    if (!needsWork(entry)) {
      continue;
    }
    const notes = releaseNotes(pkg, repository);
    if (entry.onNpm) {
      entries.push({ ...entry, notes });
      continue;
    }
    if (pkg.version === '0.0.0') {
      throw scriptError(
        'UsageError',
        'pack release',
        { package: pkg.name },
        'version 0.0.0 is a placeholder; merge the "Version Packages" pull request first',
      );
    }
    const report = inspectTarball(packPackage(pkg, directory), pkg, versions);
    if (report.findings.length > 0) {
      const details = report.findings.map(({ rule, detail }) => `${rule}: ${detail}`).join('\n');
      throw scriptError('TarballRejected', 'pack release', { package: pkg.name }, `\n${details}`);
    }
    console.log(
      `packed ${entry.gitTag}: ${report.files.length} files, ${formatBytes(report.bytes)}`,
    );
    entries.push({ ...entry, notes, tarball: basename(report.tarball) });
  }
  const plan: ReleasePlan = {
    schema: PLAN_SCHEMA,
    repository,
    baseBranch: baseBranch(),
    commit: currentCommit(),
    entries,
  };
  writeFileSync(join(directory, PLAN_FILE), `${JSON.stringify(plan, null, 2)}\n`);
  printPlan(entries);
  console.log(`Release plan: ${join(directory, PLAN_FILE)}`);
  const output = process.env.GITHUB_OUTPUT;
  if (output !== undefined) {
    writeFileSync(output, `release-dir=${directory}\nhas-work=${entries.length > 0}\n`, {
      flag: 'a',
    });
  }
};

const readPlan = (directory: string): ReleasePlan => {
  const value = readJson(join(directory, PLAN_FILE), 'read release plan');
  if (
    typeof value !== 'object' ||
    value === null ||
    !('schema' in value) ||
    value.schema !== PLAN_SCHEMA ||
    !('entries' in value) ||
    !Array.isArray(value.entries)
  ) {
    throw scriptError(
      'UsageError',
      'read release plan',
      { directory },
      `expected schema ${PLAN_SCHEMA}`,
    );
  }
  return value as ReleasePlan;
};

/** Refuses a real publish anywhere but GitHub Actions on the upstream release branch. */
const assertCanExecute = (plan: ReleasePlan): void => {
  const env = process.env;
  const expectedRef = `refs/heads/${plan.baseBranch}`;
  const npmVersion = run('npm', ['--version'], { operation: 'read npm version' }).stdout.trim();
  const checks: readonly (readonly [boolean, string])[] = [
    [env.GITHUB_ACTIONS === 'true' && env.CI === 'true', 'runs only in GitHub Actions'],
    [
      plan.repository === githubRepository(),
      `plan is for ${plan.repository}, not ${githubRepository()}`,
    ],
    [env.GITHUB_REPOSITORY === plan.repository, `GITHUB_REPOSITORY must be ${plan.repository}`],
    [env.GITHUB_REF === expectedRef, `GITHUB_REF must be ${expectedRef}`],
    [env.GITHUB_SHA === plan.commit, `tarballs were packed from ${plan.commit}, not GITHUB_SHA`],
    [(env.GH_TOKEN ?? '') !== '', 'GH_TOKEN is required to create releases'],
    [
      compareVersions(parseVersion(npmVersion), MIN_NPM) >= 0,
      `npm ${npmVersion} is older than 11.5.1`,
    ],
  ];
  const failed = checks.filter(([ok]) => !ok).map(([, reason]) => reason);
  if (failed.length > 0) {
    throw scriptError('GuardRejected', 'publish --execute', { failed }, 'refusing to publish');
  }
};

/**
 * npm tries OIDC trusted publishing first. When an `NPM_TOKEN` secret is present it is offered as
 * the fallback through a temporary userconfig that references the variable, so the value is never
 * written to disk or printed.
 */
const npmUserconfig = (scratch: string): readonly string[] => {
  if ((process.env.NPM_TOKEN ?? '') === '') {
    console.log('npm auth: OIDC trusted publishing (no NPM_TOKEN fallback)');
    return [];
  }
  const path = join(scratch, 'npmrc');
  // biome-ignore lint/suspicious/noTemplateCurlyInString: npm expands ${NPM_TOKEN} when it reads the file.
  writeFileSync(path, '//registry.npmjs.org/:_authToken=${NPM_TOKEN}\n', { mode: 0o600 });
  console.log('npm auth: OIDC trusted publishing, NPM_TOKEN as fallback');
  return ['--userconfig', path];
};

const isAlreadyPublished = (stderr: string): boolean =>
  /EPUBLISHCONFLICT|cannot publish over the previously published versions/i.test(stderr);

const publishToNpm = (
  entry: ReleaseEntry,
  tarball: string,
  execute: boolean,
  authArgs: readonly string[],
): void => {
  const args = ['publish', tarball, '--access', 'public', '--tag', entry.distTag];
  if (!execute) {
    run('npm', [...args, '--dry-run'], {
      operation: `npm publish --dry-run ${entry.gitTag}`,
      inherit: true,
    });
    return;
  }
  const result = run('npm', [...args, '--provenance', ...authArgs], {
    operation: `npm publish ${entry.gitTag}`,
    allowFailure: true,
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.exitCode === 0 || isAlreadyPublished(result.stderr)) {
    return;
  }
  throw scriptError(
    'ReleaseFailed',
    'npm publish',
    { package: entry.gitTag, exitCode: result.exitCode },
    'see the npm output above; packages that depend on it were not published',
  );
};

const createGitHubRelease = (
  plan: ReleasePlan,
  entry: ReleaseEntry,
  scratch: string,
  execute: boolean,
): void => {
  const notes = join(scratch, `${entry.gitTag.replaceAll('/', '_')}.md`);
  writeFileSync(notes, `${entry.notes}\n`);
  const args = [
    'release',
    'create',
    entry.gitTag,
    '--repo',
    plan.repository,
    '--target',
    plan.commit,
    '--title',
    entry.gitTag,
    '--notes-file',
    notes,
    `--latest=${entry.githubLatest}`,
    ...(entry.prerelease ? ['--prerelease'] : []),
  ];
  if (!execute) {
    console.log(`would run: gh ${args.join(' ')}`);
    return;
  }
  run('gh', args, { operation: `create GitHub release ${entry.gitTag}`, inherit: true });
};

const writeSummary = (lines: readonly string[]): void => {
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined && lines.length > 0) {
    writeFileSync(
      summary,
      `| Package | npm | GitHub release |\n| --- | --- | --- |\n${lines.join('\n')}\n`,
      {
        flag: 'a',
      },
    );
  }
};

const commandPublish = async (from: string | undefined, execute: boolean): Promise<void> => {
  if (from === undefined) {
    throw scriptError('UsageError', 'publish', {}, `--from <dir> is required\n${USAGE}`);
  }
  const directory = resolve(from);
  const plan = readPlan(directory);
  if (execute) {
    assertCanExecute(plan);
  }
  console.log(
    `${execute ? 'Publishing' : 'Dry run for'} ${plan.entries.length} package(s) from ${plan.commit}`,
  );
  const scratch = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'otp-publish-'));
  const summary: string[] = [];
  const failures: string[] = [];
  /** Packages that are not on npm after their turn: their dependants are not published. */
  const unavailable = new Set<string>();
  const fail = (entry: ReleaseEntry, error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    reportError(`Release ${entry.gitTag}`, message);
    failures.push(`${entry.gitTag}: ${message}`);
  };
  try {
    const authArgs = execute ? npmUserconfig(scratch) : [];
    // Entries are in dependency order, so a dependency's outcome is known before its dependants.
    for (const entry of plan.entries) {
      const blockedBy = entry.dependsOn.filter((name) => unavailable.has(name));
      if (blockedBy.length > 0) {
        unavailable.add(entry.name);
        fail(
          entry,
          scriptError(
            'ReleaseFailed',
            'publish',
            { package: entry.gitTag, blockedBy },
            'skipped because a dependency was not published',
          ),
        );
        summary.push(`| \`${entry.gitTag}\` | skipped (dependency failed) | not created |`);
        continue;
      }
      let npmResult: string;
      try {
        // Re-read the registry: an earlier, partly failed run may have published this version.
        const onNpm = (await fetchRegistryPackage(entry.name)).versions.has(entry.version);
        if (onNpm) {
          console.log(`skip npm: ${entry.gitTag} is already published`);
        } else if (entry.tarball === null) {
          throw scriptError(
            'ReleaseFailed',
            'publish',
            { package: entry.gitTag },
            'not on npm and no tarball was packed',
          );
        } else {
          publishToNpm(entry, join(directory, entry.tarball), execute, authArgs);
        }
        npmResult = onNpm ? 'already published' : `published (\`${entry.distTag}\`)`;
      } catch (error) {
        unavailable.add(entry.name);
        fail(entry, error);
        // No GitHub release for a version that is not on npm.
        summary.push(`| \`${entry.gitTag}\` | failed | not created |`);
        continue;
      }
      // A missing GitHub release does not stop dependants: they install from npm.
      let releaseResult: string;
      try {
        const release = githubReleaseStatus(plan.repository, entry.gitTag);
        if (release === 'exists') {
          console.log(`skip release: ${entry.gitTag} already exists`);
        } else {
          createGitHubRelease(plan, entry, scratch, execute);
        }
        releaseResult = release === 'exists' ? 'already exists' : 'created';
      } catch (error) {
        fail(entry, error);
        releaseResult = 'failed';
      }
      summary.push(`| \`${entry.gitTag}\` | ${npmResult} | ${releaseResult} |`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (execute) {
    writeSummary(summary);
  }
  if (failures.length > 0) {
    throw scriptError(
      'ReleaseFailed',
      execute ? 'publish' : 'publish (dry run)',
      { failed: failures.length, of: plan.entries.length },
      `\n${failures.join('\n')}\nFix the cause and re-run: published versions and existing releases are skipped.`,
    );
  }
};

runMain('Release', async () => {
  const { values, positionals } = parseArgs({
    options: {
      'out-dir': { type: 'string' },
      from: { type: 'string' },
      execute: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const [command, ...rest] = positionals;
  if (values.help || command === undefined) {
    console.log(USAGE);
    return;
  }
  if (rest.length > 0) {
    throw scriptError('UsageError', 'parse arguments', { unexpected: rest }, USAGE);
  }
  switch (command) {
    case 'plan':
      return commandPlan();
    case 'pack':
      return commandPack(values['out-dir']);
    case 'publish':
      return commandPublish(values.from, values.execute);
    default:
      throw scriptError('UsageError', 'parse arguments', { command }, `unknown command\n${USAGE}`);
  }
});
