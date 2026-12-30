import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { makeStyles, useColors } from '@/hooks/useColors';
import { formatDate } from '@/lib/utils';
import { KeyboardArea } from './KeyboardArea';
import { FieldErrors } from './FieldErrors';
import { FieldShell, FormFooter, IconButton, Input, Message, Row, Txt } from './primitives';
import { useT } from '@/hooks/useT';

/** A full-screen dialog with a title and close button. */
export function Sheet({ visible, title, onClose, children, scroll = true, footer }: {
  visible: boolean; title: string; onClose: () => void; children: ReactNode; scroll?: boolean; footer?: ReactNode;
}) {
  const tr = useT();
  const colors = useColors();
  const styles = useStyles();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <Row style={styles.sheetHeader}>
          <Txt bold size={18} style={{ flex: 1 }}>{title}</Txt>
          <IconButton icon="x" label={tr('Close')} onPress={onClose} />
        </Row>
        <FieldErrors><KeyboardArea dialog>
          {scroll ? <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
          {footer ? <FormFooter>{footer}</FormFooter> : null}
        </KeyboardArea></FieldErrors>
      </SafeAreaView>
    </Modal>
  );
}

export interface Option { value: string; label: string; subtitle?: string }

/** A field that opens a searchable list. */
export function Select({ label, value, options, onChange, placeholder: hint, error, required, disabled, allowClear, renderFooter }: {
  label?: string; value: string | null | undefined; options: Option[]; onChange: (value: string) => void;
  placeholder?: string; error?: string; required?: boolean; disabled?: boolean; allowClear?: boolean;
  /** Extra content under the list, e.g. an "Add customer" button. Call close() when done. */
  renderFooter?: (close: () => void) => ReactNode;
}) {
  const tr = useT();
  const placeholder = hint ?? tr('Select');
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.subtitle ?? ''}`.toLowerCase().includes(q)) : options;
  }, [options, search]);
  const close = () => { setOpen(false); setSearch(''); };
  const pick = (v: string) => { onChange(v); close(); };

  return (
    <FieldShell label={label} error={error} required={required}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label ?? placeholder}: ${selected?.label ?? tr('not selected')}`}
        disabled={disabled} onPress={() => setOpen(true)}
        style={[styles.field, !!error && { borderColor: colors.danger }, disabled && { backgroundColor: colors.bg }]}>
        <Txt numberOfLines={1} color={selected ? colors.text : colors.placeholder} style={{ flex: 1 }}>{selected?.label ?? placeholder}</Txt>
        <Feather name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      <Sheet visible={open} title={label ?? placeholder} onClose={close} scroll={false} footer={renderFooter?.(close)}>
        {options.length > 8 ? <Input placeholder={tr('Search')} value={search} onChangeText={setSearch} autoFocus autoCorrect={false} containerStyle={{ margin: 12 }} /> : null}
        <FlatList data={shown} keyExtractor={(o) => o.value} keyboardShouldPersistTaps="handled"
          ListHeaderComponent={allowClear && value ? <OptionRow option={{ value: '', label: tr('Clear selection') }} onPress={() => pick('')} /> : null}
          ListEmptyComponent={<Message title={tr('Nothing found')} />}
          renderItem={({ item }) => <OptionRow option={item} selected={item.value === value} onPress={() => pick(item.value)} />} />
      </Sheet>
    </FieldShell>
  );
}

function OptionRow({ option, selected, onPress }: { option: Option; selected?: boolean; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.option}>
      <View style={{ flex: 1 }}><Txt>{option.label}</Txt>{option.subtitle ? <Txt muted size={13}>{option.subtitle}</Txt> : null}</View>
      {selected ? <Feather name="check" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
}

const toLocalDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Works in local YYYY-MM-DD. Send to the API with dateToUtcIso(), as the web app does. */
export function DateField({ label, value, onChange, error, required, allowClear }: {
  label?: string; value: string; onChange: (value: string) => void; error?: string; required?: boolean; allowClear?: boolean;
}) {
  const tr = useT();
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const date = value ? new Date(`${value}T00:00:00`) : new Date();
  const press = () => {
    if (Platform.OS !== 'android') return setOpen(!open);
    DateTimePickerAndroid.open({ value: date, mode: 'date', onChange: (e, d) => { if (e.type === 'set' && d) onChange(toLocalDate(d)); } });
  };
  return (
    <FieldShell label={label} error={error} required={required}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label ?? tr('Date')}: ${value || tr('not set')}`} onPress={press} style={[styles.field, !!error && { borderColor: colors.danger }]}>
        <Txt style={{ flex: 1 }} color={value ? colors.text : colors.placeholder}>{value ? formatDate(`${value}T00:00:00`) : tr('Select date')}</Txt>
        {allowClear && value ? <IconButton icon="x" label={tr('Clear date')} onPress={() => onChange('')} /> : <Feather name="calendar" size={18} color={colors.muted} />}
      </Pressable>
      {open ? <DateTimePicker value={date} mode="date" display="inline" onChange={(_, d) => { if (d) { onChange(toLocalDate(d)); setOpen(false); } }} /> : null}
    </FieldShell>
  );
}

const useStyles = makeStyles((colors) => ({
  field: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card },
  option: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card },
  sheetHeader: { paddingLeft: 16, paddingRight: 8, minHeight: 52, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
}));
