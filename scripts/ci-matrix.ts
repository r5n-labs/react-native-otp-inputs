/**
 * Prints the compatibility matrices of CI as JSON, for `fromJSON` in `.github/workflows/ci.yml`.
 * They come from the `r5n` blocks and peer ranges of the public workspace packages, so adding a
 * package of a known kind needs no change to the workflow (see `lib/matrix.ts`).
 *
 * Usage: bun scripts/ci-matrix.ts [--github-output]
 *   --github-output  also append `floor`, `latest`, `has-floor` and `has-latest` to $GITHUB_OUTPUT
 */
import { appendFileSync } from 'node:fs';
import { parseCli } from './lib/cli.ts';
import { runMain, scriptError } from './lib/errors.ts';
import { compatibilityMatrix } from './lib/matrix.ts';
import { publicPackages } from './lib/workspace.ts';

const USAGE = 'Usage: bun scripts/ci-matrix.ts [--github-output]';

runMain('CI matrix', async () => {
  const { values } = parseCli(
    {
      options: {
        'github-output': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    },
    USAGE,
  );
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const matrix = compatibilityMatrix(publicPackages());
  console.log(JSON.stringify(matrix, null, 2));
  if (!values['github-output']) {
    return;
  }
  const output = process.env.GITHUB_OUTPUT;
  if (output === undefined || output === '') {
    throw scriptError('UsageError', 'write CI outputs', {}, 'GITHUB_OUTPUT is not set');
  }
  // One line per output: the values are single-line JSON.
  appendFileSync(
    output,
    [
      `floor=${JSON.stringify(matrix.floor)}`,
      `latest=${JSON.stringify(matrix.latest)}`,
      `has-floor=${matrix.floor.include.length > 0}`,
      `has-latest=${matrix.latest.include.length > 0}`,
      '',
    ].join('\n'),
  );
});
