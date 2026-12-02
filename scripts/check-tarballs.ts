/**
 * Packs every public workspace package with `bun pm pack` (exactly as the release does) and checks
 * each tarball against rules derived from its own manifest and `r5n.kind` (see `lib/tarball.ts`):
 * only files its `files` field lists, README and LICENSE present, every `exports`/`main`/`types`/
 * `bin` target present, kind rules (no sources in `headless` and `react` packages), and no
 * `workspace:`/`file:`-style ranges in the packed manifest.
 *
 * Usage: bun scripts/check-tarballs.ts [--keep] [package name or directory ...]
 * Build the packages first (`bun run build`).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCli } from './lib/cli.ts';
import { isScriptError, runMain, scriptError } from './lib/errors.ts';
import {
  formatBytes,
  inspectTarball,
  packPackage,
  type TarballContext,
  type TarballReport,
  workspaceTarballContext,
} from './lib/tarball.ts';
import { type PublicPackage, publicPackages, selectPackages } from './lib/workspace.ts';

type Outcome =
  | { readonly kind: 'checked'; readonly pkg: PublicPackage; readonly report: TarballReport }
  | { readonly kind: 'error'; readonly pkg: PublicPackage; readonly message: string };

const USAGE = 'Usage: bun scripts/check-tarballs.ts [--keep] [package name or directory ...]';

const check = (pkg: PublicPackage, destination: string, context: TarballContext): Outcome => {
  try {
    return {
      kind: 'checked',
      pkg,
      report: inspectTarball(packPackage(pkg, destination), pkg, context),
    };
  } catch (error) {
    if (!isScriptError(error)) {
      throw error;
    }
    return { kind: 'error', pkg, message: error.message };
  }
};

const isFailure = (outcome: Outcome): boolean =>
  outcome.kind === 'error' || outcome.report.findings.length > 0;

const print = (outcome: Outcome): void => {
  const label = `${outcome.pkg.name}@${outcome.pkg.version} (${outcome.pkg.relativeDir})`;
  switch (outcome.kind) {
    case 'error':
      console.log(`FAIL ${label}\n  - ${outcome.message.replaceAll('\n', '\n    ')}`);
      return;
    case 'checked': {
      const { files, bytes, findings } = outcome.report;
      const summary = `${files.length} files, ${formatBytes(bytes)} packed`;
      if (findings.length === 0) {
        console.log(`ok   ${label}: ${summary}`);
        return;
      }
      console.log(`FAIL ${label}: ${summary}`);
      for (const { rule, detail } of findings) {
        console.log(`  - ${rule}: ${detail}`);
      }
      return;
    }
    default: {
      const unreachable: never = outcome;
      throw new Error(`Unhandled outcome ${JSON.stringify(unreachable)}`);
    }
  }
};

runMain('Tarball check', async () => {
  const { values, positionals } = parseCli(
    {
      options: {
        keep: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
      allowPositionals: true,
    },
    USAGE,
  );
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const packages = selectPackages(publicPackages(), positionals);
  const context = workspaceTarballContext();
  const destination = mkdtempSync(join(tmpdir(), 'r5n-tarballs-'));
  try {
    const outcomes = packages.map((pkg) => check(pkg, destination, context));
    outcomes.forEach(print);
    const failed = outcomes.filter(isFailure).map((outcome) => outcome.pkg.name);
    if (failed.length > 0) {
      throw scriptError(
        'TarballRejected',
        'check package tarballs',
        { failed },
        `${failed.length} of ${outcomes.length} packages failed (details above)`,
      );
    }
  } finally {
    if (values.keep) {
      console.log(`Tarballs kept in ${destination}`);
    } else {
      rmSync(destination, { recursive: true, force: true });
    }
  }
});
