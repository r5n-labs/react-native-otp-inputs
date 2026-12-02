import { describe, expect, test } from 'bun:test';
import { render, screen } from '@r5n/test-react-native/testing-library';
import { PackageBadge } from '../index';

describe('PackageBadge', () => {
  test('renders the package name', async () => {
    await render(<PackageBadge />);
    expect(screen.getByText('{{name}}')).toBeTruthy();
  });
});
