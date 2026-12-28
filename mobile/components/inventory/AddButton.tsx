import { CanAccess, IconButton } from '@/components/ui';
import { colors } from '@/lib/theme';

/** The + in a list's header. */
export const AddButton = ({ label, permission, onPress }: { label: string; permission: string; onPress: () => void }) => (
  <CanAccess permission={permission}><IconButton icon="plus" label={label} color={colors.primary} onPress={onPress} /></CanAccess>
);
