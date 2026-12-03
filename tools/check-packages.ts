/**
 * Lints every public workspace package as it would be published: packs it with `bun pm pack` (as
 * the release does), then runs publint (`--strict`) and Are the Types Wrong? on the tarball. Both
 * run on Bun and need no npm (`attw --pack` would call `npm pack`).
 *
 * Usage: bun tools/check-packages.ts [package name or directory ...]
 * Build the packages first (`bun run build`).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCli } from './lib/cli.ts';
import { runMain, scriptError } from './lib/errors.ts';
import { run } from './lib/exec.ts';
import { lintCommands } from './lib/package-lint.ts';
import { packPackage } from './lib/tarball.ts';
import { publicPackages, repoRoot, selectPackages } from './lib/workspace.ts';

const USAGE = 'Usage: bun tools/check-packages.ts [package name or directory ...]';

runMain('Package lint', async () => {
  const { values, positionals } = parseCli(
    { options: { help: { type: 'boolean', default: false } }, allowPositionals: true },
    USAGE,
  );
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const packages = selectPackages(publicPackages(), positionals);
  const binDir = join(repoRoot, 'node_modules', '.bin');
  const destination = mkdtempSync(join(tmpdir(), 'r5n-package-lint-'));
  try {
    const failed = packages.flatMap((pkg) => {
      console.log(`\n== ${pkg.name}@${pkg.version} (${pkg.relativeDir})`);
      const tarball = packPackage(pkg, destination);
      return lintCommands(binDir, tarball)
        .filter(({ tool, args }) => {
          console.log(`-- ${tool}`);
          return (
            run('bun', args, {
              cwd: repoRoot,
              operation: `${tool} on ${pkg.name}`,
              inherit: true,
              allowFailure: true,
            }).exitCode !== 0
          );
        })
        .map(({ tool }) => `${pkg.name}: ${tool}`);
    });
    if (failed.length > 0) {
      throw scriptError(
        'CommandFailed',
        'lint packages',
        { failed },
        `${failed.length} check${failed.length === 1 ? '' : 's'} failed (details above)`,
      );
    }
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
});
