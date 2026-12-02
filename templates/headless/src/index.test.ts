import { describe, expect, it } from 'bun:test';
import { packageName } from './index';

describe('{{name}}', () => {
  it('exposes the package name', () => {
    expect(packageName).toBe('{{name}}');
  });
});
