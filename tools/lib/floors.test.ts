import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { rangeFloor } from './compat.ts';
import { FLOORS, peerRangesFor } from './floors.ts';
import { readTemplate } from './generator.ts';
import { KINDS, type PackageKind, peerProblems } from './r5n.ts';
import { compareVersions } from './semver.ts';
import { publicPackages, repoRoot } from './workspace.ts';

const TEMPLATES = join(repoRoot, 'templates');

const floorOf = (range: string): ReturnType<typeof rangeFloor> => rangeFloor(range);

describe('support floors', () => {
  it('are ranges with a lower bound, which is what the compatibility jobs derive their floor from', () => {
    for (const range of [FLOORS.react, ...Object.values(FLOORS.reactNative)]) {
      assert.notEqual(floorOf(range), undefined, range);
    }
  });

  it('give each kind the peers its rules need, and no others', () => {
    for (const kind of KINDS) {
      assert.deepEqual(peerProblems(kind, peerRangesFor(kind)), [], kind);
    }
    assert.deepEqual(peerRangesFor('headless'), {});
    assert.deepEqual(Object.keys(peerRangesFor('react')), ['react']);
    assert.deepEqual(Object.keys(peerRangesFor('react-native')).sort(), ['react', 'react-native']);
  });

  it('keep a React Native package on the React that its lowest React Native accepts', () => {
    // React 19.2.3 is what `react-native@0.86` declares as its own `react` peer.
    const react = floorOf(FLOORS.reactNative.react);
    const web = floorOf(FLOORS.react);
    assert.ok(react !== undefined && web !== undefined);
    assert.ok(
      compareVersions(react, web) >= 0,
      'React Native never accepts an older React than web',
    );
  });
});

describe('templates follow the support floors', () => {
  const peerRanges = (kind: PackageKind): Readonly<Record<string, string>> => {
    const file = readTemplate(TEMPLATES, kind).find(
      (candidate) => candidate.path === 'package.json',
    );
    assert.ok(file, `templates/${kind}/package.json exists`);
    const manifest = JSON.parse(file.content) as { peerDependencies?: Record<string, string> };
    return manifest.peerDependencies ?? {};
  };

  for (const kind of KINDS) {
    it(`${kind}: states every peer range as a token, never as a version`, () => {
      for (const [peer, range] of Object.entries(peerRanges(kind))) {
        assert.match(
          range,
          /^\{\{(react|reactNative|reactNativeReact)Peer\}\}$/,
          `${peer} in ${kind}`,
        );
      }
    });
  }

  it('react-native: the token of each peer belongs to that peer', () => {
    assert.deepEqual(peerRanges('react-native'), {
      react: '{{reactNativeReactPeer}}',
      'react-native': '{{reactNativePeer}}',
    });
    assert.deepEqual(peerRanges('react'), { react: '{{reactPeer}}' });
    assert.deepEqual(peerRanges('headless'), {});
  });
});

describe('the packages of the repository', () => {
  for (const pkg of publicPackages()) {
    it(`${pkg.name} supports nothing below the floors of its kind`, () => {
      const peers = pkg.manifest.peerDependencies ?? {};
      for (const [peer, floor] of Object.entries(peerRangesFor(pkg.r5n.kind))) {
        const range = peers[peer];
        assert.ok(range !== undefined, `${peer} peer`);
        const claimed = floorOf(range);
        const required = floorOf(floor);
        assert.ok(claimed !== undefined && required !== undefined, `${peer} floor is readable`);
        assert.ok(
          compareVersions(claimed, required) >= 0,
          `${pkg.name} peers ${peer} ${range}, below the repository floor ${floor}: raise the range in ${pkg.relativeDir}/package.json (or change tools/lib/floors.ts when the policy changed)`,
        );
      }
    });
  }
});

describe('the floors are the ones the repository ships', () => {
  // A constant lower than every package would let the generator create packages that claim support
  // the repository never tests, so it must be the lowest minimum that a published package states.
  for (const kind of KINDS.filter((candidate) => candidate !== 'headless')) {
    it(`${kind}: some package of the kind sits at the floor of each peer`, () => {
      const packages = publicPackages().filter((pkg) => pkg.r5n.kind === kind);
      if (packages.length === 0) {
        return;
      }
      for (const [peer, floor] of Object.entries(peerRangesFor(kind))) {
        const lowest = packages
          .map((pkg) => floorOf(pkg.manifest.peerDependencies?.[peer] ?? ''))
          .filter((version) => version !== undefined)
          .sort((a, b) => compareVersions(a, b))[0];
        const required = floorOf(floor);
        assert.ok(lowest !== undefined && required !== undefined, `${peer} floors are readable`);
        assert.equal(
          compareVersions(lowest, required),
          0,
          `no ${kind} package peers ${peer} at ${floor}: the constant in tools/lib/floors.ts is out of date`,
        );
      }
    });
  }
});
