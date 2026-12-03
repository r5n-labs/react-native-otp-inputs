// Runs in a child process of `src/ssr.test.tsx`. `bun test` preloads happy-dom into its own process
// only, so here neither a DOM nor an earlier module graph exists: the package is evaluated and
// rendered the way a server would do it, and the outcome is reported as JSON.
import { renderToString } from 'react-dom/server';
import { OtpInput } from '../src/index';

export interface ServerRender {
  /** `typeof document`, read before the package is evaluated. */
  readonly document: string;
  /** Arguments of every `console.error` and `console.warn` call of the first render, as text. */
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly html: string;
  readonly htmlWithoutDefaultValue: string;
}

const documentType = typeof document;
const errors: string[] = [];
const warnings: string[] = [];
console.error = (...args: unknown[]): void => {
  errors.push(args.map(String).join(' '));
};
console.warn = (...args: unknown[]): void => {
  warnings.push(args.map(String).join(' '));
};

const html = renderToString(
  <OtpInput length={4} groups={[2, 2]} defaultValue="12" name="code" renderSeparator={() => '-'} />,
);
const logged = { errors: [...errors], warnings: [...warnings] };
const htmlWithoutDefaultValue = renderToString(<OtpInput length={4} />);

const result: ServerRender = { document: documentType, ...logged, html, htmlWithoutDefaultValue };
process.stdout.write(JSON.stringify(result));
