// Runs in a child process of `src/ssr.test.ts`. `bun test` preloads happy-dom into its own process
// only, so here neither a DOM nor an earlier module graph exists: both entry points are evaluated
// the way a server would, and what they did is reported as JSON.
export interface ServerEntries {
  /** `typeof document` and `typeof window`, read before the entry points are evaluated. */
  readonly document: string;
  readonly window: string;
  readonly createOtpController: string;
  readonly attachOtpInput: string;
  /** The value of a controller created on the server. */
  readonly value: string;
}

const environment = { document: typeof document, window: typeof window };
const [core, dom] = await Promise.all([import('../src/index'), import('../src/dom')]);
const controller = core.createOtpController({ length: 4, defaultValue: '12' });

const result: ServerEntries = {
  ...environment,
  createOtpController: typeof core.createOtpController,
  attachOtpInput: typeof dom.attachOtpInput,
  value: controller.getSnapshot().value,
};
process.stdout.write(JSON.stringify(result));
