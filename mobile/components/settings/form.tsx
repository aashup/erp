import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Txt } from '@/components/ui';
import { useSync } from '@/hooks/useSync';
import { errorMessage } from '@/lib/axios';
import { useColors } from '@/hooks/useColors';
import { toast } from '@/lib/toast';
import { tr } from '@/i18n';

/** A failed save, shown in the form. A toast alone would be hidden behind an open Sheet. */
export function ErrorText({ error }: { error: unknown }) {
  const colors = useColors();
  if (!error) return null;
  return <Txt color={colors.danger} style={{ marginBottom: 12 }}>{typeof error === 'string' ? error : errorMessage(error)}</Txt>;
}

/** Back to where the user came from, or to `list` if this page was opened directly. */
export function useLeave(list: Href) {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(list));
}

/** A write to the API: refreshes `keys`, says `message`, and downloads master data again if `sync`. */
export function useSave<V = void, R = unknown>(fn: (value: V) => Promise<R>, { keys, message, sync: resync, onDone }: {
  keys: string[]; message?: string | ((result: R) => string); sync?: boolean; onDone?: (result: R, value: V) => void;
}) {
  const queryClient = useQueryClient();
  const { sync } = useSync();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, value) => {
      for (const key of keys) queryClient.invalidateQueries({ queryKey: [key] });
      if (resync) sync();
      if (message) toast.success(typeof message === 'string' ? message : message(result));
      onDone?.(result, value);
    },
  });
}

/** Form state: `set('name')` returns the change handler for that field. */
export function useForm<T extends object>(initial: T | (() => T)) {
  const [form, setForm] = useState<T>(initial);
  const set = <K extends keyof T>(key: K) => (value: T[K]) => setForm((f) => ({ ...f, [key]: value }));
  return { form, set, setForm };
}

/** The API stores a blank field as null. */
export const blankToNull = <T extends Record<string, unknown>>(form: T) =>
  Object.fromEntries(Object.entries(form).map(([k, v]) => {
    const value = typeof v === 'string' ? v.trim() : v;
    return [k, value === '' ? null : value];
  })) as { [K in keyof T]: T[K] | null };

const MAX_BYTES = 2048 * 1024; // the API's limit

/** Choose a photo and wrap it for upload as `field`. Returns null if the user cancels. */
export async function pickImage(field: string, aspect?: [number, number]): Promise<FormData | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect, quality: 0.6 });
  if (picked.canceled) return null;
  const { uri, mimeType = 'image/jpeg', fileSize } = picked.assets[0];
  if (fileSize && fileSize > MAX_BYTES) {
    toast.error(tr('Choose a photo smaller than 2 MB'));
    return null;
  }
  const data = new FormData();
  data.append(field, { uri, type: mimeType, name: `${field}.${mimeType.split('/')[1].replace('jpeg', 'jpg')}` } as unknown as Blob);
  return data;
}
