import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { Theme, themeFor } from './utils/theme';

/** The colours for the phone's current light or dark setting. */
export function useTheme(): Theme {
  return themeFor(useColorScheme());
}

/** Styles built from the theme, rebuilt only when the phone's setting changes. */
export function useStyles<T>(make: (theme: Theme) => T): [T, Theme] {
  const theme = useTheme();
  return [useMemo(() => make(theme), [make, theme]), theme];
}
