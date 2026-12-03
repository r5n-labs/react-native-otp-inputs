import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isScriptError } from './errors.ts';
import { publicPackage } from './fixtures.ts';
import { peerRangesFor } from './floors.ts';
import {
  assertPublishable,
  blockedBy,
  decidePacking,
  distTagFor,
  executeBlockers,
  type PlannedPackage,
  planEntry,
  type ReleaseStatus,
} from './release.ts';
import type { PublicPackage } from './workspace.ts';

const registry = (latest: string | undefined, published: readonly string[] = []) => ({
  distTags: latest === undefined ? {} : { latest },
  versions: new Map(published.map((version) => [version, { peerDependencies: {} }])),
});

describe('distTagFor', () => {
  it('publishes a stable version as latest, also when nothing is published yet', () => {
    assert.equal(distTagFor('1.2.3', registry(undefined)), 'latest');
    assert.equal(distTagFor('1.2.3', registry('1.2.3')), 'latest');
    assert.equal(distTagFor('2.0.0', registry('1.9.0')), 'latest');
  });

  it('gives a stable version older than latest the tag of its major', () => {
    assert.equal(distTagFor('7.4.1', registry('8.0.0')), 'latest-7');
  });

  it('gives a prerelease the tag of its first identifier, in lower case', () => {
    assert.equal(distTagFor('8.1.0-beta.0', registry('8.0.0')), 'beta');
    assert.equal(distTagFor('0.2.0-next.1', registry(undefined)), 'next');
    assert.equal(distTagFor('1.0.0-Next.2', registry('0.9.0')), 'next');
    assert.equal(distTagFor('1.0.0-Beta.1', registry('0.9.0')), 'beta');
    assert.equal(distTagFor('1.0.0-rc-1.2', registry('0.9.0')), 'rc-1');
  });

  it('gives a prerelease without a usable identifier the tag next', () => {
    assert.equal(distTagFor('1.0.0-0', registry('0.9.0')), 'next');
    assert.equal(distTagFor('1.0.0-1.2', registry('0.9.0')), 'next');
  });

  it('never gives a prerelease the tag latest, or the tag of a maintenance line', () => {
    for (const version of [
      '1.0.0-latest.1',
      '1.0.0-Latest.1',
      '1.0.0-latest',
      '1.0.0-latest-7.2',
      '1.0.0-latest-12',
      '1.0.0-x.1',
    ]) {
      for (const latest of [undefined, '0.9.0', '2.0.0']) {
        assert.equal(distTagFor(version, registry(latest)), 'next', `${version} / ${latest}`);
      }
    }
  });

  it('keeps a tag that only starts like a reserved one', () => {
    assert.equal(distTagFor('1.0.0-latest-beta.1', registry('0.9.0')), 'latest-beta');
    assert.equal(distTagFor('1.0.0-latestx.1', registry('0.9.0')), 'latestx');
  });
});

const flagship = (version: string): PublicPackage =>
  publicPackage({ name: '@acme/widgets-native', kind: 'react-native', flagship: true, version });

const plain = (version: string, extra: Partial<PublicPackage['manifest']> = {}): PublicPackage =>
  publicPackage({
    name: '@acme/widgets-react',
    kind: 'react',
    version,
    manifest: { name: '@acme/widgets-react', version, ...extra },
  });

const entryOf = (
  pkg: PublicPackage,
  latest: string | undefined,
  options: { published?: readonly string[]; release?: ReleaseStatus } = {},
) =>
  planEntry({
    pkg,
    registry: registry(latest, options.published),
    githubRelease: options.release ?? 'missing',
    publicNames: new Set(['@acme/widgets-core', '@acme/widgets-react', '@acme/widgets-native']),
  });

describe('planEntry: which release is GitHub\'s "Latest"', () => {
  it('gives it to a stable release of the flagship', () => {
    const entry = entryOf(flagship('8.0.0'), '7.4.0');
    assert.equal(entry.githubLatest, true);
    assert.equal(entry.distTag, 'latest');
    assert.equal(entry.prerelease, false);
  });

  it('never gives it to a prerelease of the flagship, whatever its tag', () => {
    for (const version of ['8.1.0-beta.0', '8.1.0-latest.1', '8.1.0-0', '8.1.0-next.3']) {
      const entry = entryOf(flagship(version), '8.0.0');
      assert.equal(entry.githubLatest, false, version);
      assert.equal(entry.prerelease, true, version);
      assert.notEqual(entry.distTag, 'latest', version);
    }
  });

  it('never gives it to a maintenance release of the flagship', () => {
    const entry = entryOf(flagship('7.4.1'), '8.0.0');
    assert.equal(entry.distTag, 'latest-7');
    assert.equal(entry.githubLatest, false);
  });

  it('gives it to no package when no package is the flagship', () => {
    const entry = entryOf(plain('1.0.0'), '0.9.0');
    assert.equal(entry.distTag, 'latest');
    assert.equal(entry.githubLatest, false);
  });

  it('records the release facts: tag, npm, GitHub release and the workspace packages it installs', () => {
    const pkg = plain('1.0.0', {
      dependencies: { '@acme/widgets-core': '^1.0.0', zod: '^4.0.0' },
      peerDependencies: peerRangesFor('react'),
      devDependencies: { '@acme/widgets-native': 'workspace:^' },
    });
    assert.deepEqual(entryOf(pkg, '1.0.0', { published: ['1.0.0'], release: 'exists' }), {
      name: '@acme/widgets-react',
      version: '1.0.0',
      gitTag: '@acme/widgets-react@1.0.0',
      distTag: 'latest',
      prerelease: false,
      githubLatest: false,
      onNpm: true,
      githubRelease: 'exists',
      tarball: null,
      dependsOn: ['@acme/widgets-core'],
    });
  });
});

const planned = (
  name: string,
  version: string,
  dependsOn: readonly string[],
  options: { onNpm?: boolean; release?: ReleaseStatus } = {},
): PlannedPackage => {
  const pkg = publicPackage({ name, kind: 'headless', version });
  return {
    pkg,
    entry: {
      name,
      version,
      gitTag: `${name}@${version}`,
      distTag: 'latest',
      prerelease: false,
      githubLatest: false,
      onNpm: options.onNpm ?? false,
      githubRelease: options.release ?? 'missing',
      tarball: null,
      dependsOn,
    },
  };
};

const decisions = (plan: readonly PlannedPackage[]): readonly string[] =>
  decidePacking(plan).map(({ entry, action }) => `${entry.name}: ${action}`);

describe('decidePacking', () => {
  it('packs what is not on npm and only releases what is', () => {
    assert.deepEqual(
      decisions([
        planned('a', '1.0.0', []),
        planned('b', '2.0.0', [], { onNpm: true }),
        planned('c', '3.0.0', [], { onNpm: true, release: 'exists' }),
      ]),
      ['a: pack', 'b: release'],
    );
  });

  it('skips a package at 0.0.0 and keeps packing the others', () => {
    assert.deepEqual(
      decisions([
        planned('a', '1.0.0', []),
        planned('zeta', '0.0.0', []),
        planned('b', '1.1.0', []),
      ]),
      ['a: pack', 'zeta: skip', 'b: pack'],
    );
  });

  it('tells the maintainer to add a changeset for the package it skips', () => {
    const [decision] = decidePacking([planned('@acme/zeta-core', '0.0.0', [])]);
    assert.equal(decision?.action, 'skip');
    assert.match(decision?.reason ?? '', /add a changeset for @acme\/zeta-core/);
    assert.doesNotMatch(decision?.reason ?? '', /merge the "Version Packages" pull request first/);
  });

  it('skips what installs a skipped package, transitively, because npm could not install it', () => {
    assert.deepEqual(
      decisions([
        planned('core', '0.0.0', []),
        planned('react', '1.0.0', ['core']),
        planned('app', '1.0.0', ['react']),
        planned('other', '1.0.0', []),
      ]),
      ['core: skip', 'react: skip', 'app: skip', 'other: pack'],
    );
    const [, dependant] = decidePacking([
      planned('core', '0.0.0', []),
      planned('react', '1.0.0', ['core']),
    ]);
    assert.match(dependant?.reason ?? '', /core/);
  });

  it('still creates the GitHub release of a package that is on npm, whatever it installs', () => {
    assert.deepEqual(
      decisions([
        planned('core', '0.0.0', []),
        planned('react', '1.0.0', ['core'], { onNpm: true }),
      ]),
      ['core: skip', 'react: release'],
    );
  });
});

describe('blockedBy', () => {
  it('names the installed packages that did not reach npm', () => {
    assert.deepEqual(blockedBy({ dependsOn: ['a', 'b', 'c'] }, new Set(['b', 'x'])), ['b']);
    assert.deepEqual(blockedBy({ dependsOn: ['a'] }, new Set(['b'])), []);
    assert.deepEqual(blockedBy({ dependsOn: [] }, new Set(['b'])), []);
  });
});

describe('assertPublishable', () => {
  it('refuses the placeholder version 0.0.0, which is never published', () => {
    assert.throws(
      () => assertPublishable({ gitTag: '@acme/zeta-core@0.0.0', version: '0.0.0' }),
      (error: unknown) =>
        isScriptError(error) &&
        error._tag === 'ReleaseFailed' &&
        error.message.includes('@acme/zeta-core@0.0.0') &&
        error.message.includes('changeset'),
    );
  });

  it('accepts a real version, 0.0.1 included', () => {
    assertPublishable({ gitTag: 'a@0.0.1', version: '0.0.1' });
    assertPublishable({ gitTag: 'a@1.0.0-beta.0', version: '1.0.0-beta.0' });
  });
});

describe('executeBlockers (the guards of a real publish)', () => {
  const plan = { repository: 'Acme/Widgets', baseBranch: 'main', commit: 'abc123' };
  const env = {
    GITHUB_ACTIONS: 'true',
    CI: 'true',
    GITHUB_REPOSITORY: 'Acme/Widgets',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: 'abc123',
    GH_TOKEN: 'token',
  };
  const facts = { env, repository: 'Acme/Widgets', npmVersion: '11.6.0' };

  it('lets a publish from the release branch of the repository through', () => {
    assert.deepEqual(executeBlockers(plan, facts), []);
  });

  it('compares repository names without regard to case, as GitHub does', () => {
    assert.deepEqual(
      executeBlockers(plan, { ...facts, env: { ...env, GITHUB_REPOSITORY: 'acme/widgets' } }),
      [],
    );
    assert.deepEqual(executeBlockers(plan, { ...facts, repository: 'ACME/WIDGETS' }), []);
  });

  const refused: readonly (readonly [string, Partial<typeof env>, RegExp])[] = [
    ['outside GitHub Actions', { GITHUB_ACTIONS: '' }, /only in GitHub Actions/],
    ['without CI', { CI: '' }, /only in GitHub Actions/],
    ['another repository', { GITHUB_REPOSITORY: 'acme/gadgets' }, /GITHUB_REPOSITORY must be/],
    ['another branch', { GITHUB_REF: 'refs/heads/feature' }, /GITHUB_REF must be/],
    ['another commit', { GITHUB_SHA: 'def456' }, /packed from abc123/],
    ['without a GitHub token', { GH_TOKEN: '' }, /GH_TOKEN is required/],
  ];
  for (const [label, change, message] of refused) {
    it(`refuses a publish ${label}`, () => {
      const blockers = executeBlockers(plan, { ...facts, env: { ...env, ...change } });
      assert.equal(blockers.length, 1);
      assert.match(blockers[0] ?? '', message);
    });
  }

  it('refuses a plan made for another repository than the workspace', () => {
    const blockers = executeBlockers(plan, { ...facts, repository: 'acme/gadgets' });
    assert.match(blockers.join('\n'), /plan is for Acme\/Widgets, not acme\/gadgets/);
  });

  it('refuses an npm older than 11.5.1, which cannot publish with trusted publishing', () => {
    assert.match(
      executeBlockers(plan, { ...facts, npmVersion: '10.9.0' }).join('\n'),
      /npm 10\.9\.0 is older than 11\.5\.1/,
    );
    assert.deepEqual(executeBlockers(plan, { ...facts, npmVersion: '11.5.1' }), []);
  });

  it('lists every reason at once', () => {
    assert.equal(
      executeBlockers(plan, { env: {}, repository: 'x/y', npmVersion: '10.0.0' }).length,
      7,
    );
  });
});
