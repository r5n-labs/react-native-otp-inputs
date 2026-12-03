import { beforeAll, expect, it } from 'bun:test';
import type { ServerRender } from '../test/render-on-server';

// Bun shares one global object and one module graph between test files, and the preload registers
// happy-dom, so a server environment needs a process of its own.
let server: ServerRender;

beforeAll(() => {
  const child = Bun.spawnSync(
    [process.execPath, `${import.meta.dir}/../test/render-on-server.tsx`],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  if (child.exitCode !== 0) {
    throw new Error(`render-on-server.tsx exited with ${child.exitCode}: ${child.stderr}`);
  }
  server = JSON.parse(child.stdout.toString()) as ServerRender;
});

it('renders on a server without a DOM or warnings', () => {
  expect(server.document).toBe('undefined');
  expect(server.errors).toEqual([]);
  expect(server.warnings).toEqual([]);
  const { html } = server;
  // W:#3: codes read left to right by default, also on right-to-left pages. W:#24: no
  // unnamed group around the only focusable element.
  expect(html).toMatch(/^<div data-otp-root="" dir="ltr" style="position:relative">/);
  expect(html.match(/data-otp-slot=""/g)).toHaveLength(4);
  expect(html).toContain('data-index="0" data-filled="" data-first-in-group="" aria-hidden="true"');
  expect(html).toContain('<div data-otp-separator="" aria-hidden="true"');
  // Attributes that matter before hydration: SMS autofill, keyboard, form field.
  expect(html).toContain('autoComplete="one-time-code"');
  expect(html).toContain('inputMode="numeric"');
  expect(html).toContain('name="code"');
  // W:#23: the `value` attribute is what `form.reset()` restores.
  expect(html).toContain('value="12"');
  // W:#6: forced colours keep the native text and caret transparent.
  expect(html).toContain('forced-color-adjust:none');
});

it('renders no value attribute without a defaultValue', () => {
  expect(server.htmlWithoutDefaultValue).not.toContain('value=');
});
