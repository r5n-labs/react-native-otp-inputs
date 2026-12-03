/**
 * The support floors of the repository: the lowest React and React Native versions a package of
 * each kind accepts in its `peerDependencies`. This is the one place that states them.
 *
 * - The package generator renders them into new packages (`templates/*` carry the tokens
 *   `{{reactPeer}}`, `{{reactNativePeer}}` and `{{reactNativeReactPeer}}`, never a version), and
 *   `floors.test.ts` fails when a template or a package in the repository claims less.
 * - The compatibility jobs (`compat-react.ts`, `compat-rn.ts`) do not read this file. They derive
 *   their floor from the peer ranges in each package manifest, which is what consumers install
 *   against, so a package that raises its own floor is tested at the new one.
 *
 * Policy (`.github/RELEASING.md`, "Support floors", and the convention of the same name in
 * `docs/monorepo.md`): the React Native floor of an adapter is the lowest
 * React Native version that reactnative.dev/releases lists as Active or End of Cycle when the
 * major version is released, with the React version that release itself accepts. The React floor of
 * a web package follows React, not React Native. Floors are raised only in a major release, with
 * the reason in the changeset. Last checked on 2026-12-02: React Native 0.86 (End of Cycle), 0.87
 * and 0.88 (Active) were supported; `react-native@0.86` declares `react@^19.2.3`.
 */
import type { PackageKind } from './r5n.ts';

export interface SupportFloors {
  /** `peerDependencies.react` of a `react` package (React DOM). */
  readonly react: string;
  /** `peerDependencies` of a `react-native` package. */
  readonly reactNative: {
    readonly 'react-native': string;
    readonly react: string;
  };
}

export const FLOORS: SupportFloors = {
  react: '>=19',
  reactNative: { 'react-native': '>=0.86', react: '>=19.2.3' },
};

/** The `peerDependencies` a new package of `kind` starts with. */
export const peerRangesFor = (kind: PackageKind): Readonly<Record<string, string>> => {
  switch (kind) {
    case 'headless':
      return {};
    case 'react':
      return { react: FLOORS.react };
    case 'react-native':
      return FLOORS.reactNative;
    default: {
      const unreachable: never = kind;
      throw new Error(`Unhandled package kind ${String(unreachable)}`);
    }
  }
};
