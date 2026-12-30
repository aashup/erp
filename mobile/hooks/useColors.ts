import type { ImageStyle, TextStyle, ViewStyle } from 'react-native';
import type { Colors } from '@/lib/theme';
import { useThemeStore } from '@/store/themeStore';

/** The colours of the chosen theme. The component is drawn again when the theme changes. */
export const useColors = (): Colors => useThemeStore((s) => s.colors);

/** Shared styles that use colours: `const useStyles = makeStyles((colors) => ({ … }))`. */
export function makeStyles<T extends Record<string, ViewStyle | TextStyle | ImageStyle>>(create: (colors: Colors) => T): () => T {
  const made = new WeakMap<Colors, T>();
  return () => {
    const colors = useColors();
    let styles = made.get(colors);
    if (!styles) made.set(colors, styles = create(colors));
    return styles;
  };
}
