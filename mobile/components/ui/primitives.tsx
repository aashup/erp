import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { usePermissions } from '@/hooks/usePermissions';
import { makeStyles, useColors } from '@/hooks/useColors';
import type { Colors } from '@/lib/theme';
import { useHasFieldErrors, useReportFieldError } from './FieldErrors';
import { useT } from '@/hooks/useT';
import { tr } from '@/i18n';

export { toNumber } from '@/lib/utils';

export type IconName = ComponentProps<typeof Feather>['name'];
export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

const tones = (colors: Colors): Record<Tone, { bg: string; fg: string }> => ({
  neutral: { bg: colors.border, fg: colors.text },
  primary: { bg: colors.primaryLight, fg: colors.primaryDark },
  success: { bg: colors.successLight, fg: colors.success },
  warning: { bg: colors.warningLight, fg: colors.warning },
  danger: { bg: colors.dangerLight, fg: colors.danger },
});

export function Txt({ muted, bold, size = 15, color, right, style, children, numberOfLines }: {
  muted?: boolean; bold?: boolean; size?: number; color?: string; right?: boolean;
  style?: StyleProp<TextStyle>; children?: ReactNode; numberOfLines?: number;
}) {
  const colors = useColors();
  return (
    <Text numberOfLines={numberOfLines} style={[{
      fontSize: size, color: color ?? (muted ? colors.muted : colors.text),
      fontWeight: bold ? '600' : '400', textAlign: right ? 'right' : undefined,
    }, style]}>{children}</Text>
  );
}

export function Card({ children, style, onPress, title }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; title?: string;
}) {
  const styles = useStyles();
  const body = <>{title ? <Txt bold style={{ marginBottom: 8 }}>{title}</Txt> : null}{children}</>;
  return onPress
    ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.7 }]}>{body}</Pressable>
    : <View style={[styles.card, style]}>{body}</View>;
}

/** Children side by side, first at the left edge and last at the right. */
export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.row, style]}>{children}</View>;
}

export function KeyValue({ label, value, bold }: { label: string; value: ReactNode; bold?: boolean }) {
  return (
    <Row style={{ paddingVertical: 4, alignItems: 'flex-start' }}>
      <Txt muted={!bold} bold={bold}>{label}</Txt>
      {typeof value === 'string' || typeof value === 'number' || value == null
        ? <Txt bold={bold} right style={{ flex: 1 }}>{value ?? '—'}</Txt> : value}
    </Row>
  );
}

/** The label may be a constant or a word from the server, such as a status: it is translated here. */
export function Badge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const tr = useT();
  const colors = useColors();
  const styles = useStyles();
  const { bg, fg } = tones(colors)[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Txt size={12} bold color={fg}>{tr(label)}</Txt>
    </View>
  );
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, style, small }: {
  title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger'; loading?: boolean;
  disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; small?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const fg = variant === 'secondary' ? colors.text : colors.onFill;
  const bg = { primary: colors.primary, secondary: colors.card, danger: colors.danger }[variant];
  const off = disabled || loading;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off} onPress={onPress}
      style={({ pressed }) => [styles.button, small && { minHeight: 44, paddingHorizontal: 12 },
        { backgroundColor: bg, borderColor: variant === 'secondary' ? colors.border : bg, opacity: off ? 0.5 : pressed ? 0.8 : 1 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Feather name={icon} size={18} color={fg} /> : null}
      <Txt bold color={fg}>{title}</Txt>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color, disabled }: {
  icon: IconName; label: string; onPress: () => void; color?: string; disabled?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
      style={({ pressed }) => [styles.iconButton, (pressed || disabled) && { opacity: 0.4 }]}>
      <Feather name={icon} size={20} color={color ?? colors.text} />
    </Pressable>
  );
}

export function FieldShell({ label, error, required, children, style }: {
  label?: string; error?: string; required?: boolean; children: ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  useReportFieldError(!!error);
  return (
    <View style={[{ marginBottom: 12 }, style]}>
      {label ? <Txt size={13} bold style={{ marginBottom: 4 }}>{label}{required ? ' *' : ''}</Txt> : null}
      {children}
      {error ? <Txt size={13} color={colors.danger} style={{ marginTop: 4 }}>{error}</Txt> : null}
    </View>
  );
}

/** The bar with Save buttons under a form. */
export function FormFooter({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const tr = useT();
  const colors = useColors();
  const wrong = useHasFieldErrors();
  return (
    <View style={[{ padding: 12, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }, style]}>
      {wrong ? <Txt size={13} color={colors.danger} style={{ marginBottom: 8 }}>{tr('Check the fields marked in red.')}</Txt> : null}
      {children}
    </View>
  );
}

export function Input({ label, error, required, containerStyle, style, ...props }: TextInputProps & {
  label?: string; error?: string; required?: boolean; containerStyle?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <FieldShell label={label} error={error} required={required} style={containerStyle}>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.placeholder} {...props}
        style={[styles.input, props.multiline && { minHeight: 88, textAlignVertical: 'top' },
          !!error && { borderColor: colors.danger }, props.editable === false && { backgroundColor: colors.bg }, style]} />
    </FieldShell>
  );
}

/** A number typed as text, so "1." and an empty box survive typing. Convert with toNumber() on save. */
export function NumberInput(props: ComponentProps<typeof Input>) {
  return <Input keyboardType="decimal-pad" selectTextOnFocus {...props} />;
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)} style={[styles.row, { minHeight: 48 }]}>
      <View style={{ flex: 1 }}><Txt>{label}</Txt>{hint ? <Txt muted size={13}>{hint}</Txt> : null}</View>
      <Feather name={value ? 'check-square' : 'square'} size={24} color={value ? colors.primary : colors.muted} />
    </Pressable>
  );
}

/** Option labels are translated here. */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  const tr = useT();
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.segmented}>
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: o.value === value }} onPress={() => onChange(o.value)}
          style={[styles.segment, o.value === value && { backgroundColor: colors.card }]}>
          <Txt size={13} bold={o.value === value} color={o.value === value ? colors.primary : colors.muted}>{tr(o.label)}</Txt>
        </Pressable>
      ))}
    </View>
  );
}

export function Loading() {
  const colors = useColors();
  const styles = useStyles();
  return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>;
}

export function Message({ title, detail, action, onAction }: { title: string; detail?: string; action?: string; onAction?: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.center}>
      <Txt bold style={{ textAlign: 'center' }}>{title}</Txt>
      {detail ? <Txt muted style={{ textAlign: 'center', marginTop: 4 }}>{detail}</Txt> : null}
      {action && onAction ? <Button title={action} onPress={onAction} variant="secondary" style={{ marginTop: 16 }} /> : null}
    </View>
  );
}

/** Ask before anything that cannot be undone. */
export function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: tr('Cancel'), style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export function CanAccess({ permission, children }: { permission: string; children: ReactNode }) {
  return usePermissions().hasPermission(permission) ? <>{children}</> : null;
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.card, borderRadius: 10, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' },
  button: { minHeight: 48, borderRadius: 8, borderWidth: 1, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: colors.card },
  segmented: { flexDirection: 'row', backgroundColor: colors.border, borderRadius: 8, padding: 3, marginBottom: 12 },
  segment: { flex: 1, minHeight: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
}));
