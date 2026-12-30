import { RefreshControl, type RefreshControlProps } from 'react-native';
import { useColors } from '@/hooks/useColors';

/** Pull to refresh, in the colours of the theme. */
export function Refresher(props: RefreshControlProps) {
  const colors = useColors();
  return <RefreshControl {...props} colors={[colors.primary]} tintColor={colors.primary} progressBackgroundColor={colors.card} />;
}
