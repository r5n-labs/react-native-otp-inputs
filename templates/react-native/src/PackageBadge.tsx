import type { ReactElement } from 'react';
import { Text } from 'react-native';

const packageName = '{{name}}';

/** Renders the name of this package. Replace it with the first real component. */
export const PackageBadge = (): ReactElement => <Text>{packageName}</Text>;
