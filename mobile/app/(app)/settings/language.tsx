import { ChoiceCard } from '@/components/settings/ChoiceCard';
import { Card, Screen, Txt } from '@/components/ui';
import { useT } from '@/hooks/useT';
import { msg } from '@/i18n';
import { useLanguageStore, type LanguageChoice } from '@/store/languageStore';

/** Each language in its own words, so that everyone finds theirs. */
const LANGUAGES: { value: LanguageChoice; title: string; detail: string }[] = [
  { value: 'en', title: 'English', detail: 'The app in English' },
  { value: 'hi', title: 'हिंदी', detail: 'ऐप हिंदी में' },
  { value: 'system', title: msg('Same as phone'), detail: msg('Hindi when the phone is in Hindi, otherwise English') },
];

export default function LanguagePage() {
  const tr = useT();
  const { choice, choose } = useLanguageStore();
  return (
    <Screen title={tr('Language')}>
      <Card>
        {LANGUAGES.map((l) => <ChoiceCard key={l.value} title={l.title} detail={l.detail} selected={choice === l.value} onPress={() => choose(l.value)} />)}
      </Card>
      <Txt muted size={13}>{tr('Saved on this phone only. Bills for customers, and the names you have typed, do not change.')}</Txt>
    </Screen>
  );
}
