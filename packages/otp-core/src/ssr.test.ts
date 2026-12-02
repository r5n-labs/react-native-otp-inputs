import { expect, it } from 'vitest';

it('imports both entries without a DOM (server-side rendering)', async () => {
  expect(typeof document).toBe('undefined');
  expect(typeof window).toBe('undefined');
  const [core, dom] = await Promise.all([import('./index'), import('./dom')]);
  expect(typeof core.createOtpController).toBe('function');
  expect(typeof dom.attachOtpInput).toBe('function');
  const controller = core.createOtpController({ length: 4, defaultValue: '12' });
  expect(controller.getSnapshot().value).toBe('12');
});
