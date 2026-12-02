import { render, screen } from '@testing-library/react-native';
import { PackageBadge } from '../index';

describe('PackageBadge', () => {
  test('renders the package name', async () => {
    await render(<PackageBadge />);
    expect(screen.getByText('{{name}}')).toBeTruthy();
  });
});
