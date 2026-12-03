/**
 * Typed, expected failures of the release scripts. Every error names the operation, the input it
 * worked on and what went wrong, so a CI log line is enough to act on.
 */
export type ScriptErrorTag =
  | 'UsageError'
  | 'CommandFailed'
  | 'WorkspaceInvalid'
  | 'TarballRejected'
  | 'BuildFailed'
  | 'SizeExceeded'
  | 'TemplateInvalid'
  | 'RegistryUnavailable'
  | 'GuardRejected'
  | 'ReleaseFailed';

export interface ScriptError extends Error {
  readonly _tag: ScriptErrorTag;
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
}

const formatInput = (input: Readonly<Record<string, unknown>>): string =>
  Object.entries(input)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(', ');

/** Never put secrets in `input`: it is printed. */
export const scriptError = (
  tag: ScriptErrorTag,
  operation: string,
  input: Readonly<Record<string, unknown>>,
  failure: string,
  cause?: unknown,
): ScriptError => {
  const details = formatInput(input);
  const message = `${operation} failed${details === '' ? '' : ` (${details})`}: ${failure}`;
  const error = new Error(message, cause === undefined ? undefined : { cause });
  return Object.assign(error, { name: `ScriptError[${tag}]`, _tag: tag, operation, input });
};

export const isScriptError = (value: unknown): value is ScriptError =>
  value instanceof Error && '_tag' in value && 'operation' in value;

const isGitHubActions = (): boolean => process.env.GITHUB_ACTIONS === 'true';

/** Prints an error as a GitHub annotation in Actions, as plain text elsewhere. */
export const reportError = (title: string, message: string): void => {
  const escaped = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.error(isGitHubActions() ? `::error title=${title}::${escaped}` : `error: ${message}`);
};

/** Prints a warning as a GitHub annotation in Actions, as plain text elsewhere. */
export const reportWarning = (title: string, message: string): void => {
  const escaped = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.warn(isGitHubActions() ? `::warning title=${title}::${escaped}` : `warning: ${message}`);
};

/** Runs a script entry point, turning failures into a readable message and exit code 1. */
export const runMain = (title: string, main: () => Promise<void>): void => {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    reportError(title, message);
    if (!isScriptError(error) && error instanceof Error && error.stack !== undefined) {
      console.error(error.stack);
    }
    process.exitCode = 1;
  });
};
