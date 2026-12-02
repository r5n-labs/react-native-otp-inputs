/**
 * Builds workspace packages with Bun: JavaScript from `Bun.build`, declarations from `tsc`, laid out as
 * the package's own `exports` map says (see `lib/build-plan.ts`). What is built follows `r5n.kind`.
 *
 * Usage:
 *   bun tools/build.ts                      the package that contains the current directory
 *   bun tools/build.ts --package <name|dir> one package (repeatable)
 *   bun tools/build.ts --all                every package, dependencies first
 *
 * Per-package scripts call it as `"build": "bun ../../tools/build.ts"`.
 */
import { resolve, sep } from 'node:path';
import { type BuildablePackage, buildPackage } from './lib/build.ts';
import { parseCli } from './lib/cli.ts';
import { runMain, scriptError } from './lib/errors.ts';
import { formatBytes } from './lib/tarball.ts';
import {
  listWorkspacePackages,
  selectPackages,
  sortByDependencies,
  type WorkspacePackage,
} from './lib/workspace.ts';

const USAGE = `Usage: bun tools/build.ts [--all | --package <name or directory> ...]
Without options it builds the workspace package that contains the current directory.`;

const isBuildable = (pkg: WorkspacePackage): pkg is BuildablePackage => pkg.r5n !== undefined;

/** The package whose folder contains `directory`. */
const packageAt = (
  packages: readonly WorkspacePackage[],
  directory: string,
): WorkspacePackage | undefined =>
  packages
    .filter((pkg) => directory === pkg.dir || directory.startsWith(`${pkg.dir}${sep}`))
    .sort((a, b) => b.dir.length - a.dir.length)[0];

/** Packages without an `r5n` block are skipped when private (test support) and rejected when public. */
const buildable = (packages: readonly WorkspacePackage[]): readonly BuildablePackage[] =>
  packages.flatMap((pkg): BuildablePackage[] => {
    if (isBuildable(pkg)) {
      return [pkg];
    }
    if (pkg.isPrivate) {
      console.log(`skip ${pkg.name}: private package without an "r5n" block`);
      return [];
    }
    throw scriptError(
      'WorkspaceInvalid',
      'select packages to build',
      { package: pkg.name },
      `${pkg.relativeDir}/package.json has no "r5n" block, so the build does not know its kind`,
    );
  });

runMain('Build', async () => {
  const { values } = parseCli(
    {
      options: {
        all: { type: 'boolean', default: false },
        package: { type: 'string', multiple: true },
        help: { type: 'boolean', default: false },
      },
    },
    USAGE,
  );
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const all = sortByDependencies(listWorkspacePackages());
  const selected = values.all
    ? all
    : values.package !== undefined && values.package.length > 0
      ? sortByDependencies(selectPackages(all, values.package))
      : (() => {
          const here = packageAt(all, resolve(process.cwd()));
          if (here === undefined) {
            throw scriptError(
              'UsageError',
              'select packages to build',
              { cwd: process.cwd() },
              `the current directory is not inside a workspace package\n${USAGE}`,
            );
          }
          return [here];
        })();
  for (const pkg of buildable(selected)) {
    const started = performance.now();
    const report = await buildPackage(pkg);
    const seconds = ((performance.now() - started) / 1000).toFixed(2);
    console.log(`built ${pkg.name} (${pkg.r5n.kind}, ${report.strategy}) in ${seconds}s`);
    for (const file of report.files) {
      console.log(`  ${file.path.padEnd(52)} ${formatBytes(file.bytes)}`);
    }
  }
});
