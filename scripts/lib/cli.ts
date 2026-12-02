import { type ParseArgsConfig, parseArgs } from 'node:util';
import { scriptError } from './errors.ts';

/**
 * `parseArgs` that reports an unknown flag, a missing value or an ambiguous value as a `UsageError`
 * with the usage text, instead of a stack trace from Node.
 */
export const parseCli = <Config extends ParseArgsConfig>(
  config: Config,
  usage: string,
): ReturnType<typeof parseArgs<Config>> => {
  try {
    return parseArgs(config);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw scriptError('UsageError', 'parse arguments', {}, `${reason}\n${usage}`, error);
  }
};
