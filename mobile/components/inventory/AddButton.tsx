import { CanAccess, IconButton } from '@/components/ui';
import { useColors } from '@/hooks/useColors';

/** The + in a list's header. */
export const AddButton = ({ label, permission, onPress }: { label: string; permission: string; onPress: () => void }) => {
  const colors = useColors();
  return (
  <CanAccess permission={permission}><IconButton icon="plus" label={label} color={colors.primary} onPress={onPress} /></CanAccess>
);
};
