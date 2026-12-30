import { useState } from 'react';
import { Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useFYStore } from '@/store/fyStore';
import { Card, Row, Sheet, Txt } from './ui';
import { useT } from '@/hooks/useT';

/** The financial year every list and report is filtered by, as in the web header. */
export function FYSelector() {
  const tr = useT();
  const colors = useColors();
  const { selectedFY, allFYs, setSelectedFY } = useFYStore();
  const [open, setOpen] = useState(false);
  if (!selectedFY) return null;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Financial year {selectedFY}. Change', { selectedFY: selectedFY.label })} onPress={() => setOpen(true)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16 }}>
        <Feather name="calendar" size={16} color={colors.primary} /><Txt bold size={14} color={colors.primary}>{selectedFY.label}</Txt>
      </Pressable>
      <Sheet visible={open} title={tr('Financial year')} onClose={() => setOpen(false)}>
        {allFYs.map((fy) => (
          <Card key={fy.id} onPress={() => { setSelectedFY(fy); setOpen(false); }}>
            <Row><Txt bold={fy.id === selectedFY.id}>{fy.label}{fy.is_current ? ' (current)' : ''}</Txt>
              {fy.id === selectedFY.id ? <Feather name="check" size={20} color={colors.primary} /> : null}</Row>
          </Card>
        ))}
      </Sheet>
    </>
  );
}
