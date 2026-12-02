import { spawnSync } from 'node:child_process';
import { scriptError } from './errors.ts';

export interface CommandResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface RunOptions {
  /** Describes the step for error messages, for example `pack @r5n/otp-core`. */
  readonly operation: string;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Stream output to the terminal instead of capturing it. */
  readonly inherit?: boolean;
  /** Return non-zero exits instead of throwing. */
  readonly allowFailure?: boolean;
}

const tail = (text: string, lines: number): string =>
  text.trim().split('\n').slice(-lines).join('\n');

/**
 * Runs a command without a shell (arguments are never interpolated). Never pass secrets as
 * arguments: they appear in error messages. Pass them through `env` instead.
 */
export const run = (
  command: string,
  args: readonly string[],
  options: RunOptions,
): CommandResult => {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: options.inherit === true ? 'inherit' : 'pipe',
  });
  const commandLine = [command, ...args].join(' ');
  if (result.error !== undefined) {
    throw scriptError(
      'CommandFailed',
      options.operation,
      { command: commandLine },
      `could not start: ${result.error.message}`,
      result.error,
    );
  }
  const outcome: CommandResult = {
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    exitCode: result.status ?? 1,
  };
  if (outcome.exitCode === 0 || options.allowFailure === true) {
    return outcome;
  }
  const output = tail(outcome.stderr === '' ? outcome.stdout : outcome.stderr, 15);
  throw scriptError(
    'CommandFailed',
    options.operation,
    { command: commandLine, exitCode: outcome.exitCode },
    output === '' ? 'non-zero exit' : `non-zero exit\n${output}`,
  );
};
