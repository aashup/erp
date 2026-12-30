import { useEffect } from 'react';
import { Pressable, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { useToastStore } from '@/lib/toast';

export function Toast() {
  const colors = useColors();
  const { current, hide } = useToastStore();
  const { top } = useSafeAreaInsets();
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(hide, current.kind === 'error' ? 5000 : 3000);
    return () => clearTimeout(t);
  }, [current, hide]);
  if (!current) return null;
  const backgroundColor = { success: colors.success, error: colors.danger, info: colors.text }[current.kind];
  return (
    <Pressable onPress={hide} accessibilityRole="alert" accessibilityLiveRegion="polite"
      style={{ position: 'absolute', top: top + 8, left: 16, right: 16, padding: 14, borderRadius: 8, backgroundColor }}>
      <Text style={{ color: colors.onFill, fontSize: 15 }}>{current.message}</Text>
    </Pressable>
  );
}
