import { beforeAll, expect, it } from 'bun:test';
import type { ServerEntries } from '../test/server-entries';

// Bun shares one global object and one module graph between test files, and the preload registers
// happy-dom, so a server environment needs a process of its own.
let server: ServerEntries;

beforeAll(() => {
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../test/server-entries.ts`], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (child.exitCode !== 0) {
    throw new Error(`server-entries.ts exited with ${child.exitCode}: ${child.stderr}`);
  }
  server = JSON.parse(child.stdout.toString()) as ServerEntries;
});

it('imports both entries without a DOM (server-side rendering)', () => {
  expect(server.document).toBe('undefined');
  expect(server.window).toBe('undefined');
  expect(server.createOtpController).toBe('function');
  expect(server.attachOtpInput).toBe('function');
  expect(server.value).toBe('12');
});
