/**
 * Packs every public workspace package with `bun pm pack` (exactly as the release does) and checks
 * each tarball: only allow-listed files, README and LICENSE present, every `exports`/`main`/
 * `types`/`bin` target present, and no `workspace:`/`file:`-style ranges in the packed manifest.
 *
 * Usage: bun scripts/check-tarballs.ts [--keep] [package name or directory ...]
 * Build the packages first (`bun run build`).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isScriptError, runMain, scriptError } from './lib/errors.ts';
import { formatBytes, inspectTarball, packPackage, type TarballReport } from './lib/tarball.ts';
import {
  listWorkspacePackages,
  publicPackages,
  selectPackages,
  type WorkspacePackage,
} from './lib/workspace.ts';

type Outcome =
  | { readonly kind: 'checked'; readonly pkg: WorkspacePackage; readonly report: TarballReport }
  | { readonly kind: 'error'; readonly pkg: WorkspacePackage; readonly message: string };

const USAGE = 'Usage: bun scripts/check-tarballs.ts [--keep] [package name or directory ...]';

const check = (
  pkg: WorkspacePackage,
  destination: string,
  versions: ReadonlyMap<string, string>,
): Outcome => {
  try {
    return {
      kind: 'checked',
      pkg,
      report: inspectTarball(packPackage(pkg, destination), pkg, versions),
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
  const { values, positionals } = parseArgs({
    options: {
      keep: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const packages = selectPackages(publicPackages(), positionals);
  const versions = new Map(listWorkspacePackages().map((pkg) => [pkg.name, pkg.version]));
  const destination = mkdtempSync(join(tmpdir(), 'otp-tarballs-'));
  try {
    const outcomes = packages.map((pkg) => check(pkg, destination, versions));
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
