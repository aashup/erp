import { Pressable, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { useT } from '@/hooks/useT';

/** One of a few options, shown with its description. Both are translated here. */
export function ChoiceCard({ title, detail, selected, disabled, onPress }: {
  title: string; detail?: string; selected: boolean; disabled?: boolean; onPress: () => void;
}) {
  const tr = useT();
  const colors = useColors();
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={tr(title)} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      style={{ flexDirection: 'row', gap: 10, padding: 12, marginBottom: 8, borderRadius: 8, borderWidth: 2, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primaryLight : colors.card }}>
      <View style={{ flex: 1 }}><Txt bold>{tr(title)}</Txt>{detail ? <Txt muted size={13}>{tr(detail)}</Txt> : null}</View>
      {selected ? <Feather name="check" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
}
