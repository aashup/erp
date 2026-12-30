import { Pressable, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ChoiceCard } from '@/components/settings/ChoiceCard';
import { Card, Screen, Txt } from '@/components/ui';
import { useColors } from '@/hooks/useColors';
import { accents, themeColors } from '@/lib/theme';
import { useThemeStore, type ThemeMode } from '@/store/themeStore';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';

const MODES: { value: ThemeMode; title: string; detail: string }[] = [
  { value: 'light', title: msg('Light'), detail: msg('Dark text on a light background') },
  { value: 'dark', title: msg('Dark'), detail: msg('Light text on a dark background') },
  { value: 'system', title: msg('Same as phone'), detail: msg('Changes when the phone turns dark mode on or off') },
];

export default function Theme() {
  const tr = useT();
  const colors = useColors();
  const { mode, accent, dark, setMode, setAccent } = useThemeStore();
  return (
    <Screen title={tr('Theme')}>
      <Card title={tr('Appearance')}>
        {MODES.map((m) => <ChoiceCard key={m.value} title={m.title} detail={m.detail} selected={mode === m.value} onPress={() => setMode(m.value)} />)}
      </Card>
      <Card title={tr('Accent colour')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {accents.map((a) => (
            <Pressable key={a.value} accessibilityRole="radio" accessibilityLabel={tr(a.label)} accessibilityState={{ selected: a.value === accent }}
              onPress={() => setAccent(a.value)} style={{ width: '25%', alignItems: 'center', paddingVertical: 8, gap: 4 }}>
              <View style={{ padding: 3, borderRadius: 999, borderWidth: 2, borderColor: a.value === accent ? colors.text : 'transparent' }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: themeColors(dark, a.value).primary }}>
                  {a.value === accent ? <Feather name="check" size={20} color={colors.onFill} /> : null}
                </View>
              </View>
              <Txt size={13} bold={a.value === accent}>{tr(a.label)}</Txt>
            </Pressable>
          ))}
        </View>
      </Card>
      <Txt muted size={13}>{tr('Saved on this phone only. Printed bills do not change.')}</Txt>
    </Screen>
  );
}
