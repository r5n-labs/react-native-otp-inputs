/**
 * The decisions of `scripts/publish.ts`, apart from its side effects (registry, `gh`, `npm`, files):
 * which dist-tag a version takes, whether a release is GitHub's "Latest", which packages `pack`
 * skips, which a failed dependency blocks, and whether a real publish may run. Pure, so each is
 * tested on its own.
 */
import { scriptError } from './errors.ts';
import type { RegistryPackage } from './registry.ts';
import { compareVersions, isPrerelease, parseVersion } from './semver.ts';
import { type PublicPackage, RUNTIME_DEPENDENCY_FIELDS } from './workspace.ts';

export type ReleaseStatus = 'exists' | 'missing' | 'unknown';

export interface ReleaseEntry {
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
export type PlannedEntry = Omit<ReleaseEntry, 'notes'>;

export interface PlannedPackage {
  readonly pkg: PublicPackage;
  readonly entry: PlannedEntry;
}

/** The version of a package nobody has released yet: the generator creates packages at it. */
export const PLACEHOLDER_VERSION = '0.0.0';

export const isPlaceholderVersion = (version: string): boolean => version === PLACEHOLDER_VERSION;

/**
 * Dist-tags that mean something to npm or to this tooling: `latest` is the default install and
 * `latest-<major>` the tag of a maintenance line. A prerelease must never take either, and `x`
 * is a valid semver range, which npm refuses as a tag.
 */
const RESERVED_DIST_TAG = /^(?:latest(?:-\d+)?|x)$/;

/**
 * The dist-tag a version is published under.
 *
 * - A prerelease takes its first identifier (`8.1.0-beta.0` -> `beta`, lower-cased). Without a usable
 *   identifier (`1.0.0-0`) or with a reserved one (`1.0.0-latest.1`, `1.0.0-latest-7.2`) it takes
 *   `next`, so a prerelease can never become what `npm install` picks.
 * - A stable version older than the registry's `latest` is a maintenance release: `latest-<major>`.
 * - Any other stable version takes `latest`.
 */
export const distTagFor = (
  version: string,
  registry: Pick<RegistryPackage, 'distTags'>,
): string => {
  const parsed = parseVersion(version);
  if (isPrerelease(parsed)) {
    const [identifier = ''] = parsed.prerelease;
    const tag = identifier.toLowerCase();
    return /^[a-z][a-z0-9-]*$/.test(tag) && !RESERVED_DIST_TAG.test(tag) ? tag : 'next';
  }
  const latest = registry.distTags.latest;
  return latest !== undefined && compareVersions(parsed, parseVersion(latest)) < 0
    ? `latest-${parsed.major}`
    : 'latest';
};

/** The public workspace packages `pkg` installs, in any runtime dependency field. */
export const runtimeDependsOn = (
  pkg: PublicPackage,
  publicNames: ReadonlySet<string>,
): readonly string[] =>
  [
    ...new Set(
      RUNTIME_DEPENDENCY_FIELDS.flatMap((field) => Object.keys(pkg.manifest[field] ?? {})),
    ),
  ].filter((name) => publicNames.has(name));

export interface PlanEntryInput {
  readonly pkg: PublicPackage;
  readonly registry: Pick<RegistryPackage, 'distTags' | 'versions'>;
  readonly githubRelease: ReleaseStatus;
  readonly publicNames: ReadonlySet<string>;
}

/**
 * What a release does for one package. Only the flagship of a product takes GitHub's "Latest", and
 * only for a stable release that npm also tags `latest`: a prerelease or a maintenance release of
 * the flagship never does, and a package without the flag never does.
 */
export const planEntry = ({
  pkg,
  registry,
  githubRelease,
  publicNames,
}: PlanEntryInput): PlannedEntry => {
  const distTag = distTagFor(pkg.version, registry);
  return {
    name: pkg.name,
    version: pkg.version,
    gitTag: `${pkg.name}@${pkg.version}`,
    distTag,
    prerelease: isPrerelease(parseVersion(pkg.version)),
    githubLatest: pkg.r5n.flagship && distTag === 'latest',
    onNpm: registry.versions.has(pkg.version),
    githubRelease,
    tarball: null,
    dependsOn: runtimeDependsOn(pkg, publicNames),
  };
};

export const needsWork = (entry: PlannedEntry): boolean =>
  !entry.onNpm || entry.githubRelease !== 'exists';

export interface PackDecision {
  readonly pkg: PublicPackage;
  readonly entry: PlannedEntry;
  /**
   * `release` only creates the GitHub release (the version is on npm already), `pack` also packs a
   * tarball, `skip` leaves the package out of the plan.
   */
  readonly action: 'release' | 'pack' | 'skip';
  readonly reason: string;
}

/**
 * Decides, in dependency order, what `pack` does with each package that needs work. A package that
 * is not on npm and still has the placeholder version has had no release prepared (the usual cause is
 * a missing changeset): it is skipped, and so is everything that would install it, because that
 * could not be installed from npm either. The other packages are not held back.
 */
export const decidePacking = (planned: readonly PlannedPackage[]): readonly PackDecision[] => {
  const skipped = new Set<string>();
  return planned
    .filter(({ entry }) => needsWork(entry))
    .map(({ pkg, entry }): PackDecision => {
      if (entry.onNpm) {
        return { pkg, entry, action: 'release', reason: '' };
      }
      if (isPlaceholderVersion(entry.version)) {
        skipped.add(entry.name);
        return {
          pkg,
          entry,
          action: 'skip',
          reason: `version ${PLACEHOLDER_VERSION} is a placeholder: add a changeset for ${entry.name} (bun run changeset), then merge the "Version Packages" pull request it produces`,
        };
      }
      const blockers = entry.dependsOn.filter((name) => skipped.has(name));
      if (blockers.length > 0) {
        skipped.add(entry.name);
        return {
          pkg,
          entry,
          action: 'skip',
          reason: `it installs ${blockers.join(', ')}, which cannot be released yet`,
        };
      }
      return { pkg, entry, action: 'pack', reason: '' };
    });
};

/** The packages `entry` installs that did not reach npm in this run: it must not be published either. */
export const blockedBy = (
  entry: Pick<ReleaseEntry, 'dependsOn'>,
  unavailable: ReadonlySet<string>,
): readonly string[] => entry.dependsOn.filter((name) => unavailable.has(name));

/** A real publish never sends the placeholder version to npm, whatever the plan file says. */
export const assertPublishable = (entry: Pick<ReleaseEntry, 'gitTag' | 'version'>): void => {
  if (isPlaceholderVersion(entry.version)) {
    throw scriptError(
      'ReleaseFailed',
      'publish',
      { package: entry.gitTag },
      `version ${PLACEHOLDER_VERSION} is a placeholder and is never published; add a changeset for the package`,
    );
  }
};

/** npm trusted publishing (OIDC) needs npm CLI 11.5.1 or newer. */
export const MIN_NPM = parseVersion('11.5.1');

export interface ExecuteFacts {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** `owner/name` from the root package.json. */
  readonly repository: string;
  readonly npmVersion: string;
}

/**
 * Why a real publish must be refused (an empty list means it may run): it runs only in GitHub
 * Actions, from the upstream repository's release branch, at the commit that was packed. GitHub
 * names are case-insensitive, so repositories are compared in lower case.
 */
export const executeBlockers = (
  plan: { readonly repository: string; readonly baseBranch: string; readonly commit: string },
  { env, repository, npmVersion }: ExecuteFacts,
): readonly string[] => {
  const expectedRef = `refs/heads/${plan.baseBranch}`;
  const same = (left: string | undefined, right: string): boolean =>
    left?.toLowerCase() === right.toLowerCase();
  const checks: readonly (readonly [boolean, string])[] = [
    [env.GITHUB_ACTIONS === 'true' && env.CI === 'true', 'runs only in GitHub Actions'],
    [same(plan.repository, repository), `plan is for ${plan.repository}, not ${repository}`],
    [same(env.GITHUB_REPOSITORY, plan.repository), `GITHUB_REPOSITORY must be ${plan.repository}`],
    [env.GITHUB_REF === expectedRef, `GITHUB_REF must be ${expectedRef}`],
    [env.GITHUB_SHA === plan.commit, `tarballs were packed from ${plan.commit}, not GITHUB_SHA`],
    [(env.GH_TOKEN ?? '') !== '', 'GH_TOKEN is required to create releases'],
    [
      compareVersions(parseVersion(npmVersion), MIN_NPM) >= 0,
      `npm ${npmVersion} is older than 11.5.1`,
    ],
  ];
  return checks.filter(([ok]) => !ok).map(([, reason]) => reason);
};
