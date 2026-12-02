import { describe, expect, it } from 'vitest';
import { packageName } from './index';

describe('{{name}}', () => {
  it('exposes the package name', () => {
    expect(packageName).toBe('{{name}}');
  });
});
