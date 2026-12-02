import { parseCli } from './cli.ts';
import { scriptError } from './errors.ts';
import type { NewPackageInput } from './generator.ts';
import { KINDS, type PackageKind } from './r5n.ts';

export const NEW_PACKAGE_USAGE =
  'Usage: bun run new-package -- --product <id> --kind headless|react|react-native --name <npm name> [--scope @scope] [--description <text>] [--dry-run]';

const isKind = (value: string): value is PackageKind =>
  (KINDS as readonly string[]).includes(value);

export interface NewPackageArgs {
  readonly input: NewPackageInput;
  readonly dryRun: boolean;
}

/**
 * Reads the command line of `scripts/new-package.ts`. Returns `undefined` for `--help` (the usage
 * has been printed); a bad flag, a missing value or an unknown kind is a `UsageError` with the usage.
 */
export const readNewPackageArgs = (argv: readonly string[]): NewPackageArgs | undefined => {
  // `bun run new-package -- --flag` may pass the separator on; options follow it either way.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const { values } = parseCli(
    {
      args: [...args],
      options: {
        product: { type: 'string' },
        kind: { type: 'string' },
        name: { type: 'string' },
        scope: { type: 'string' },
        description: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    },
    NEW_PACKAGE_USAGE,
  );
  if (values.help) {
    console.log(NEW_PACKAGE_USAGE);
    return undefined;
  }
  const { product, kind, name } = values;
  if (product === undefined || kind === undefined || name === undefined) {
    const missing = (['product', 'kind', 'name'] as const)
      .filter((flag) => values[flag] === undefined)
      .map((flag) => `--${flag}`);
    throw scriptError(
      'UsageError',
      'parse arguments',
      { missing },
      `${missing.join(', ')} required\n${NEW_PACKAGE_USAGE}`,
    );
  }
  if (!isKind(kind)) {
    throw scriptError(
      'UsageError',
      'parse arguments',
      { kind },
      `--kind must be one of ${KINDS.join(', ')}\n${NEW_PACKAGE_USAGE}`,
    );
  }
  return {
    input: { product, kind, name, scope: values.scope, description: values.description },
    dryRun: values['dry-run'],
  };
};
